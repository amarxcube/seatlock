import { UpdateMeRequest } from '@seatlock/shared';
import { zodDto } from '../common/zod-validation.pipe.js';
import type { User } from '../generated/prisma/client.js';

export class UpdateMeDto extends zodDto(UpdateMeRequest) {}

/** The `User` schema in openapi.yaml. Lists fields explicitly so the password hash can't leak. */
export function toUserDto(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
  };
}

export type UserDto = ReturnType<typeof toUserDto>;
