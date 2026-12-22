import { Inject, Injectable } from '@nestjs/common';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { UserRole } from '@seatlock/shared';
import { z } from 'zod';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

export const ACCESS_TOKEN_SECONDS = 15 * 60;

const Claims = z.object({ sub: z.uuid(), role: UserRole });

/** Stateless access tokens (ADR-0008): HS256, 15 minutes, claims `sub` and `role`. */
@Injectable()
export class AccessTokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  sign(user: { id: string; role: UserRole }): Promise<string> {
    return this.jwt.signAsync(
      { sub: user.id, role: user.role },
      { secret: this.config.JWT_SECRET, algorithm: 'HS256', expiresIn: ACCESS_TOKEN_SECONDS },
    );
  }

  async verify(token: string): Promise<{ id: string; role: UserRole }> {
    try {
      const payload: unknown = await this.jwt.verifyAsync(token, {
        secret: this.config.JWT_SECRET,
        algorithms: ['HS256'],
      });
      const { sub, role } = Claims.parse(payload);
      return { id: sub, role };
    } catch (error) {
      throw new AppError(error instanceof TokenExpiredError ? 'TOKEN_EXPIRED' : 'UNAUTHENTICATED');
    }
  }
}
