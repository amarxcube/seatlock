import {
  ForgotPasswordRequest,
  LoginRequest,
  RegisterRequest,
  ResetPasswordRequest,
} from '@seatlock/shared';
import { zodDto } from '../common/zod-validation.pipe.js';
import type { Session } from '../sessions/sessions.service.js';
import { toUserDto } from '../users/user.dto.js';

export class RegisterDto extends zodDto(RegisterRequest) {}
export class LoginDto extends zodDto(LoginRequest) {}
export class ForgotPasswordDto extends zodDto(ForgotPasswordRequest) {}
export class ResetPasswordDto extends zodDto(ResetPasswordRequest) {}

/** The `AuthResponse` schema in openapi.yaml. The refresh token travels only in the cookie. */
export function toAuthResponse(session: Session) {
  return {
    accessToken: session.accessToken,
    expiresIn: session.expiresIn,
    user: toUserDto(session.user),
  };
}

export type AuthResponse = ReturnType<typeof toAuthResponse>;
