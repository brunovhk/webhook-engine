import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { pageArgs, pageMeta } from '../common/dto/pagination.dto';
import { Env } from '../config/env';
import { WebhookEndpoint } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { generateSigningSecret } from '../signing/signature.service';
import { CreateEndpointDto } from './dto/create-endpoint.dto';
import {
  EndpointListResponseDto,
  EndpointResponseDto,
  EndpointWithSecretResponseDto,
} from './dto/endpoint-response.dto';
import { ListEndpointsQueryDto } from './dto/list-endpoints-query.dto';
import { DEFAULT_GRACE_PERIOD_SECONDS } from './dto/rotate-secret.dto';
import { UpdateEndpointDto } from './dto/update-endpoint.dto';
import { assertAllowedTargetUrl, UrlPolicyError } from './url-policy';

interface RateLimit {
  rateLimitMax?: number | null;
  rateLimitWindowMs?: number | null;
}

@Injectable()
export class EndpointsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipher,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async create(
    tenantId: string,
    dto: CreateEndpointDto,
  ): Promise<EndpointWithSecretResponseDto> {
    this.assertRateLimitPair(dto);
    await this.assertUrl(dto.url);
    const secret = generateSigningSecret();
    const endpoint = await this.prisma.webhookEndpoint.create({
      data: { ...dto, tenantId, secret: this.cipher.encrypt(secret) },
    });

    return { ...this.toResponse(endpoint), secret };
  }

  async findAll(
    tenantId: string,
    { page, limit }: ListEndpointsQueryDto,
  ): Promise<EndpointListResponseDto> {
    const where = { tenantId, deletedAt: null };
    const [endpoints, total] = await this.prisma.$transaction([
      this.prisma.webhookEndpoint.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs({ page, limit }),
      }),
      this.prisma.webhookEndpoint.count({ where }),
    ]);

    return {
      data: endpoints.map((endpoint) => this.toResponse(endpoint)),
      meta: pageMeta({ page, limit }, total),
    };
  }

  async findOne(tenantId: string, id: string): Promise<EndpointResponseDto> {
    return this.toResponse(await this.getOwned(tenantId, id));
  }

  async isProtected(tenantId: string, id: string): Promise<boolean> {
    const endpoint = await this.prisma.webhookEndpoint.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { isProtectedDemo: true },
    });
    return endpoint?.isProtectedDemo ?? false;
  }

  async update(
    tenantId: string,
    id: string,
    dto: UpdateEndpointDto,
  ): Promise<EndpointResponseDto> {
    const current = await this.getOwned(tenantId, id);
    this.assertRateLimitPair({
      rateLimitMax:
        dto.rateLimitMax === undefined
          ? current.rateLimitMax
          : dto.rateLimitMax,
      rateLimitWindowMs:
        dto.rateLimitWindowMs === undefined
          ? current.rateLimitWindowMs
          : dto.rateLimitWindowMs,
    });
    if (dto.url !== undefined) {
      await this.assertUrl(dto.url);
    }

    const endpoint = await this.prisma.webhookEndpoint.update({
      where: { id, tenantId, deletedAt: null },
      data: { ...dto },
    });
    return this.toResponse(endpoint);
  }

  async remove(tenantId: string, id: string): Promise<void> {
    await this.prisma.webhookEndpoint.update({
      where: { id, tenantId, deletedAt: null },
      data: { deletedAt: new Date(), isActive: false },
    });
  }

  async rotateSecret(
    tenantId: string,
    id: string,
    gracePeriodSeconds: number = DEFAULT_GRACE_PERIOD_SECONDS,
  ): Promise<EndpointWithSecretResponseDto> {
    const current = await this.getOwned(tenantId, id);
    const secret = generateSigningSecret();
    const keepPrevious = gracePeriodSeconds > 0;

    // Matching on the old value stops concurrent rotations from silently
    // discarding a secret that was already handed out.
    const [endpoint] = await this.prisma.webhookEndpoint.updateManyAndReturn({
      where: { id, tenantId, deletedAt: null, secret: current.secret },
      data: {
        secret: this.cipher.encrypt(secret),
        previousSecret: keepPrevious ? current.secret : null,
        previousSecretExpiresAt: keepPrevious
          ? new Date(Date.now() + gracePeriodSeconds * 1000)
          : null,
      },
    });
    if (!endpoint) {
      throw new ConflictException('The secret was rotated concurrently');
    }

    return { ...this.toResponse(endpoint), secret };
  }

  private async getOwned(
    tenantId: string,
    id: string,
  ): Promise<WebhookEndpoint> {
    const endpoint = await this.prisma.webhookEndpoint.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
    if (!endpoint) {
      throw new NotFoundException('Endpoint not found');
    }
    return endpoint;
  }

  private assertRateLimitPair(limit: RateLimit): void {
    if ((limit.rateLimitMax ?? null) === null) {
      if ((limit.rateLimitWindowMs ?? null) === null) {
        return;
      }
    } else if ((limit.rateLimitWindowMs ?? null) !== null) {
      return;
    }
    throw new BadRequestException(
      'rateLimitMax and rateLimitWindowMs must be set together',
    );
  }

  private async assertUrl(url: string): Promise<void> {
    try {
      await assertAllowedTargetUrl(url, {
        liveDemo: this.config.get('LIVE_DEMO_ENABLED', { infer: true }),
        production:
          this.config.get('NODE_ENV', { infer: true }) === 'production',
        sandboxBaseUrl: this.config.get('SANDBOX_BASE_URL', { infer: true }),
      });
    } catch (error: unknown) {
      if (error instanceof UrlPolicyError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  // Explicit field list so secrets can never leak through a spread.
  private toResponse(endpoint: WebhookEndpoint): EndpointResponseDto {
    return {
      id: endpoint.id,
      url: endpoint.url,
      description: endpoint.description,
      eventTypes: endpoint.eventTypes,
      isActive: endpoint.isActive,
      isProtectedDemo: endpoint.isProtectedDemo,
      timeoutMs: endpoint.timeoutMs,
      rateLimitMax: endpoint.rateLimitMax,
      rateLimitWindowMs: endpoint.rateLimitWindowMs,
      previousSecretExpiresAt: endpoint.previousSecretExpiresAt,
      createdAt: endpoint.createdAt,
      updatedAt: endpoint.updatedAt,
    };
  }
}
