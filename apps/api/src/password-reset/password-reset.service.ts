import { Injectable } from '@nestjs/common';
import { AppError } from '../common/app-error.js';
import { hashToken, newOpaqueToken } from '../common/opaque-token.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { PasswordService } from '../users/password.service.js';
import { UsersService } from '../users/users.service.js';
import { PasswordResetRepository } from './password-reset.repository.js';

export const RESET_TOKEN_MINUTES = 30;
const RETENTION_MS = 24 * 60 * 60 * 1000;

export interface ResetEmail {
  email: string;
  token: string;
}

@Injectable()
export class PasswordResetService {
  constructor(
    private readonly tokens: PasswordResetRepository,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
    private readonly outbox: OutboxService,
  ) {}

  /** Asks for a reset email. Says nothing about whether the account exists. */
  async request(email: string): Promise<void> {
    const user = await this.users.findByEmail(email);
    if (user?.status === 'active') {
      await this.outbox.add('email.password_reset', { userId: user.id });
    }
  }

  /**
   * Called by the worker when it sends the email. If the job is retried, the user gets another
   * valid link; earlier ones keep working until one is used or they expire.
   */
  async issue(userId: string): Promise<ResetEmail | null> {
    const user = await this.users.findById(userId);
    if (user?.status !== 'active') return null;
    const { token, tokenHash } = newOpaqueToken();
    await this.tokens.create(
      user.id,
      tokenHash,
      new Date(Date.now() + RESET_TOKEN_MINUTES * 60_000),
    );
    return { email: user.email, token };
  }

  /** Sets the new password and signs the user out everywhere. */
  async reset(token: string, password: string): Promise<void> {
    const tokenHash = hashToken(token);
    // Checked before hashing, so made-up tokens can't be used to burn CPU.
    const userId = await this.tokens.findUserId(tokenHash);
    if (!userId) throw new AppError('RESET_TOKEN_INVALID');
    this.passwords.assertNotCommon(password);
    const passwordHash = await this.passwords.hash(password);

    await this.tokens.transaction(async (tx) => {
      // First, so two links for one user, used at the same moment, can't block each other.
      await this.users.lock(userId, tx);
      if (!(await this.tokens.claim(tokenHash, tx))) throw new AppError('RESET_TOKEN_INVALID');
      await this.users.setPasswordHash(userId, passwordHash, tx);
      await this.tokens.invalidateAll(userId, tx);
      await this.sessions.endAllForUser(userId, tx);
    });
  }

  /** Housekeeping: removes tokens after a day (docs/database.md §9). */
  deleteOld(now = Date.now()): Promise<number> {
    return this.tokens.deleteCreatedBefore(new Date(now - RETENTION_MS));
  }
}
