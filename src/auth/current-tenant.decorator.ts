import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthenticatedRequest } from './request';

export const CurrentTenant = createParamDecorator(
  (_: unknown, context: ExecutionContext): string => {
    const { tenantId } = context
      .switchToHttp()
      .getRequest<AuthenticatedRequest>();
    if (!tenantId) {
      throw new UnauthorizedException();
    }
    return tenantId;
  },
);
