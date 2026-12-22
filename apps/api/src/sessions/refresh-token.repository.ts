import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import type { Prisma, RefreshToken } from '../generated/prisma/client.js';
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

  create(data: NewRefreshToken, tx: Tx): Promise<RefreshToken> {
    return tx.refreshToken.create({ data: { id: uuidv7(), ...data } });
  }

  findByHash(tokenHash: Uint8Array<ArrayBuffer>, tx: Tx): Promise<RefreshToken | null> {
    return tx.refreshToken.findUnique({ where: { tokenHash } });
  }

  /** Records the family's new token as the successor of the ones it has just replaced. */
  async setSuccessor(familyId: string, successorId: string, tx: Tx): Promise<void> {
    await tx.refreshToken.updateMany({
      where: { familyId, replacedBy: null, id: { not: successorId } },
      data: { replacedBy: successorId },
    });
  }

  /** Returns how many tokens were still active. The caller holds the user's lock. */
  revokeFamily(familyId: string, tx: Tx): Promise<number> {
    return this.revoke({ familyId }, tx);
  }

  /** The caller holds the user's lock. */
  async revokeAllForUser(userId: string, tx: Tx): Promise<void> {
    await this.revoke({ userId }, tx);
  }

  private async revoke(owner: { familyId: string } | { userId: string }, tx: Tx): Promise<number> {
    const { count } = await tx.refreshToken.updateMany({
      where: { ...owner, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return count;
  }

  async deleteEndedBefore(cutoff: Date): Promise<number> {
    const { count } = await this.prisma.refreshToken.deleteMany({
      where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
    });
    return count;
  }
}
