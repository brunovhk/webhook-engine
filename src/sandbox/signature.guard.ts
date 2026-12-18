import {
  CanActivate,
  ExecutionContext,
  Injectable,
  RawBodyRequest,
  UnauthorizedException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCipher } from '../signing/secret-cipher.service';
import { activeSecrets, SignatureService } from '../signing/signature.service';

/** Verifies a delivery the way a real consumer would, over the raw body. */
@Injectable()
export class SignatureGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: SecretCipher,
    private readonly signatures: SignatureService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<RawBodyRequest<Request>>();
    if (!(await this.isSigned(request))) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
    return true;
  }

  private async isSigned(request: RawBodyRequest<Request>): Promise<boolean> {
    const endpointId = request.header('x-webhook-endpoint-id');
    const header = request.header('x-webhook-signature');
    const payload = request.rawBody?.toString('utf8');
    if (!endpointId || !isUUID(endpointId) || !header || !payload) {
      return false;
    }
    const endpoint = await this.prisma.webhookEndpoint.findUnique({
      where: { id: endpointId },
    });
    if (!endpoint) {
      return false;
    }

    const { previousSecret, previousSecretExpiresAt } = endpoint;
    const secrets = activeSecrets(
      {
        current: this.cipher.decrypt(endpoint.secret),
        previous: previousSecret ? this.cipher.decrypt(previousSecret) : null,
        previousExpiresAt: previousSecretExpiresAt,
      },
      new Date(),
    );
    const nowSeconds = Math.floor(Date.now() / 1000);
    return secrets.some((secret) =>
      this.signatures.verify({ payload, header, secret, nowSeconds }),
    );
  }
}
