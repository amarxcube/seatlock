import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import type { Prisma, RefreshToken, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Tx = Prisma.TransactionClient;

export interface NewRefreshToken {
  userId: string;
  familyId: string;
  tokenHash: Uint8Array<ArrayBuffer>;
  expiresAt: Date;
  userAgent: string | undefined;
  ip: string | undefined;
}

@Injectable()
export class RefreshTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }

  create(data: NewRefreshToken, tx: Tx = this.prisma): Promise<RefreshToken> {
    return tx.refreshToken.create({ data: { id: uuidv7(), ...data } });
  }

  findByHash(
    tokenHash: Uint8Array<ArrayBuffer>,
    tx: Tx = this.prisma,
  ): Promise<(RefreshToken & { user: User }) | null> {
    return tx.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
  }

  /** Revokes one token; false if someone else already did. The row lock settles simultaneous calls. */
  async claim(id: string, tx: Tx): Promise<boolean> {
    const { count } = await tx.refreshToken.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count === 1;
  }

  /**
   * Accepts a token that was replaced after `since` once more, by revoking whatever replaced it.
   * False if it was replaced earlier, or if nothing in its family is active: then the session was
   * ended (logout, password reset, reuse) and must stay that way.
   */
  async claimAgain(id: string, familyId: string, since: Date, tx: Tx): Promise<boolean> {
    // Changes nothing, but locks the row, so simultaneous calls with one token take turns.
    const { count } = await tx.refreshToken.updateMany({
      where: { id, replacedBy: { not: null }, revokedAt: { gte: since } },
      data: { familyId },
    });
    return count === 1 && (await this.revokeFamily(familyId, tx)) > 0;
  }

  /** Records the family's new token as the successor of the ones it has just replaced. */
  async setSuccessor(familyId: string, successorId: string, tx: Tx): Promise<void> {
    await tx.refreshToken.updateMany({
      where: { familyId, replacedBy: null, id: { not: successorId } },
      data: { replacedBy: successorId },
    });
  }

  /** Returns how many tokens were still active. */
  revokeFamily(familyId: string, tx: Tx = this.prisma): Promise<number> {
    return this.revoke({ familyId }, tx);
  }

  async revokeAllForUser(userId: string, tx: Tx = this.prisma): Promise<void> {
    await this.revoke({ userId }, tx);
  }

  /**
   * Runs twice on purpose. If a refresh is in progress, the first update waits for it but can't
   * see the token it has just created; the second one can (READ COMMITTED takes a new snapshot
   * for each statement).
   */
  private async revoke(owner: { familyId: string } | { userId: string }, tx: Tx): Promise<number> {
    const args = { where: { ...owner, revokedAt: null }, data: { revokedAt: new Date() } };
    const first = await tx.refreshToken.updateMany(args);
    const second = await tx.refreshToken.updateMany(args);
    return first.count + second.count;
  }

  async deleteEndedBefore(cutoff: Date): Promise<number> {
    const { count } = await this.prisma.refreshToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    });
    return count;
  }
}
