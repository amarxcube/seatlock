import { Injectable, Logger } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import { AppError } from '../common/app-error.js';
import { hashToken, newOpaqueToken } from '../common/opaque-token.js';
import type { Prisma, User } from '../generated/prisma/client.js';
import { UsersService } from '../users/users.service.js';
import { ACCESS_TOKEN_SECONDS, AccessTokenService } from './access-token.service.js';
import { RefreshTokenRepository } from './refresh-token.repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_MS = 7 * DAY_MS;
/** How long a token still works after it was replaced (ADR-0018). */
const REUSE_GRACE_MS = 10_000;
const RETENTION_MS = 30 * DAY_MS;

/** Where a session was started from; stored for support and later for a "your devices" list. */
export interface ClientInfo {
  ip: string | undefined;
  userAgent: string | undefined;
}

export interface Session {
  user: User;
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

/** Login sessions: rotating refresh tokens with reuse detection (ADR-0008). */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger('Sessions');

  constructor(
    private readonly tokens: RefreshTokenRepository,
    private readonly accessTokens: AccessTokenService,
    private readonly users: UsersService,
  ) {}

  /**
   * Starts a new token family for a user whose password was just checked. If the password was
   * reset in the meantime, the session must not outlive the reset, so it isn't created.
   */
  async start(user: User, client: ClientInfo): Promise<Session> {
    const { token, tokenHash } = newOpaqueToken();
    await this.tokens.transaction(async (tx) => {
      const current = await this.users.lock(user.id, tx);
      if (current?.passwordHash !== user.passwordHash || current.status !== user.status) {
        throw new AppError('INVALID_CREDENTIALS');
      }
      await this.tokens.create(
        { ...this.lifetime(client), userId: user.id, familyId: uuidv7(), tokenHash },
        tx,
      );
    });
    return this.toSession(user, token);
  }

  /**
   * Swaps a refresh token for a new one. A token that was already used means it was stolen, so
   * the whole family is revoked.
   *
   * Except in the first seconds: a page that is reloaded while refreshing loses the response and
   * sends the old token again. That is accepted, and the successor it never received stops working.
   * If a thief sent it instead, the real user holds that successor and sets off the alarm next.
   *
   * The transaction returns null instead of throwing, because throwing would roll back the
   * revocation it just made.
   */
  async refresh(refreshToken: string, client: ClientInfo): Promise<Session> {
    const session = await this.tokens.transaction(async (tx) => {
      const locked = await this.lockByToken(refreshToken, tx);
      if (!locked) return null;
      const { user, token } = locked;
      const { userId, familyId } = token;

      const usable =
        !token.revokedAt ||
        (token.replacedBy !== null && token.revokedAt.getTime() >= Date.now() - REUSE_GRACE_MS);
      if (!usable) {
        this.logger.warn({ userId, familyId }, 'Refresh token reused; family revoked');
      }
      // If nothing was active, the session had already ended and must stay that way.
      const wasActive = (await this.tokens.revokeFamily(familyId, tx)) > 0;
      if (!usable || !wasActive || token.expiresAt <= new Date() || user.status !== 'active') {
        return null;
      }

      const next = newOpaqueToken();
      const created = await this.tokens.create(
        { ...this.lifetime(client), userId, familyId, tokenHash: next.tokenHash },
        tx,
      );
      await this.tokens.setSuccessor(familyId, created.id, tx);
      return { user, refreshToken: next.token };
    });
    if (!session) throw new AppError('REFRESH_INVALID');
    return this.toSession(session.user, session.refreshToken);
  }

  /** Ends the session the token belongs to. Unknown tokens are ignored: the result is the same. */
  async end(refreshToken: string): Promise<void> {
    await this.tokens.transaction(async (tx) => {
      const locked = await this.lockByToken(refreshToken, tx);
      if (locked) await this.tokens.revokeFamily(locked.token.familyId, tx);
    });
  }

  /** When called because the password or status changed, change the user first, in the same transaction. */
  endAllForUser(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    return this.tokens.revokeAllForUser(userId, tx);
  }

  /** Housekeeping: removes tokens 30 days after they ended (docs/database.md §9). */
  deleteOld(now = Date.now()): Promise<number> {
    return this.tokens.deleteEndedBefore(new Date(now - RETENTION_MS));
  }

  /** Locks the token's user, then reads the token again: it may have changed while waiting. */
  private async lockByToken(refreshToken: string, tx: Prisma.TransactionClient) {
    const hash = hashToken(refreshToken);
    const found = await this.tokens.findByHash(hash, tx);
    const user = found && (await this.users.lock(found.userId, tx));
    const token = user && (await this.tokens.findByHash(hash, tx));
    return token ? { user, token } : null;
  }

  private lifetime(client: ClientInfo) {
    return {
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_MS),
      ip: client.ip,
      userAgent: client.userAgent?.slice(0, 500),
    };
  }

  private async toSession(user: User, refreshToken: string): Promise<Session> {
    const accessToken = await this.accessTokens.sign(user);
    return { user, accessToken, expiresIn: ACCESS_TOKEN_SECONDS, refreshToken };
  }
}
