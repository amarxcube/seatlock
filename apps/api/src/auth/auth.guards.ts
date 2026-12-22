import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@seatlock/shared';
import { AppError } from '../common/app-error.js';
import { AccessTokenService } from '../sessions/access-token.service.js';
import { type AuthenticatedRequest, PUBLIC, ROLES } from './auth.decorators.js';

/** Requires `Authorization: Bearer <access token>` on every route that isn't @Public(). */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessTokens: AccessTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets(context))) return true;
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw new AppError('UNAUTHENTICATED');
    request.user = await this.accessTokens.verify(token);
    return true;
  }
}

/** Enforces @Roles(). Runs after JwtAuthGuard. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<UserRole[]>(ROLES, targets(context));
    if (!allowed) return true;
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user || !allowed.includes(user.role)) throw new AppError('FORBIDDEN');
    return true;
  }
}

function targets(context: ExecutionContext) {
  return [context.getHandler(), context.getClass()];
}
