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

  async setReplacedBy(id: string, replacedBy: string, tx: Tx): Promise<void> {
    await tx.refreshToken.update({ where: { id }, data: { replacedBy } });
  }

  revokeFamily(familyId: string, tx: Tx = this.prisma): Promise<void> {
    return this.revoke({ familyId }, tx);
  }

  revokeAllForUser(userId: string, tx: Tx = this.prisma): Promise<void> {
    return this.revoke({ userId }, tx);
  }

  /**
   * Runs twice on purpose. If a refresh is in progress, the first update waits for it but can't
   * see the token it has just created; the second one can (READ COMMITTED takes a new snapshot
   * for each statement).
   */
  private async revoke(owner: { familyId: string } | { userId: string }, tx: Tx): Promise<void> {
    const args = { where: { ...owner, revokedAt: null }, data: { revokedAt: new Date() } };
    await tx.refreshToken.updateMany(args);
    await tx.refreshToken.updateMany(args);
  }

  async deleteEndedBefore(cutoff: Date): Promise<number> {
    const { count } = await this.prisma.refreshToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    });
    return count;
  }
}
