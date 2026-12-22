import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { UserRole } from '@seatlock/shared';
import type { Request } from 'express';

export interface AuthUser {
  id: string;
  role: UserRole;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

export const PUBLIC = 'auth:public';
export const ROLES = 'auth:roles';

/** No sign-in needed. Every other route requires a valid access token. */
export const Public = () => SetMetadata(PUBLIC, true);

/** Restricts a route to these roles (`x-roles` in openapi.yaml). */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

/** The signed-in user. Only for routes that aren't public. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!user) throw new Error('@CurrentUser() used on a public route');
  return user;
});
