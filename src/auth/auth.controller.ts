import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { Env } from '../config/env';
import { DemoSessionRateLimitGuard } from '../rate-limit/demo-session-rate-limit.guard';
import { DemoEnabledGuard } from './demo-enabled.guard';
import { DemoSessionResponseDto } from './dto/demo-session-response.dto';
import { assertTrustedOrigin, readSessionCookie } from './request';
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  SessionService,
} from './session.service';

@ApiTags('auth')
@Controller('auth')
@UseGuards(DemoEnabledGuard)
export class AuthController {
  constructor(
    private readonly sessions: SessionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Post('demo-session')
  @UseGuards(DemoSessionRateLimitGuard)
  @ApiResponse({ status: HttpStatus.TOO_MANY_REQUESTS })
  @ApiOperation({ summary: 'Start a cookie session for the demo tenant' })
  @ApiResponse({ status: HttpStatus.CREATED, type: DemoSessionResponseDto })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'Demo disabled' })
  async createDemoSession(
    @Res({ passthrough: true }) response: Response,
  ): Promise<DemoSessionResponseDto> {
    const sessionId = await this.sessions.createDemoSession();
    response.cookie(SESSION_COOKIE, sessionId, {
      ...this.cookieOptions(),
      maxAge: SESSION_TTL_SECONDS * 1000,
    });
    return { expiresInSeconds: SESSION_TTL_SECONDS };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'End the current demo session' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  @ApiResponse({ status: HttpStatus.FORBIDDEN, description: 'Bad origin' })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, description: 'Demo disabled' })
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const sessionId = readSessionCookie(request);
    if (sessionId) {
      assertTrustedOrigin(
        request,
        this.config.get('CORS_ORIGINS', { infer: true }),
      );
      await this.sessions.destroy(sessionId);
    }
    response.clearCookie(SESSION_COOKIE, this.cookieOptions());
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      signed: true,
      path: '/',
    };
  }
}
