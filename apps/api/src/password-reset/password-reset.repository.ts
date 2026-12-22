import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Hash = Uint8Array<ArrayBuffer>;

@Injectable()
export class PasswordResetRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work);
  }

  async create(userId: string, tokenHash: Hash, expiresAt: Date): Promise<void> {
    await this.prisma.passwordResetToken.create({
      data: { id: uuidv7(), userId, tokenHash, expiresAt },
    });
  }

  /** The user a still-usable token belongs to. */
  async findUserId(tokenHash: Hash): Promise<string | null> {
    const row = await this.prisma.passwordResetToken.findFirst({
      where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() }, user: { status: 'active' } },
      select: { userId: true },
    });
    return row?.userId ?? null;
  }

  /** Marks the token used; false if it was used or expired in the meantime. */
  async claim(tokenHash: Hash, tx: Prisma.TransactionClient): Promise<boolean> {
    const { count } = await tx.passwordResetToken.updateMany({
      where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    return count === 1;
  }

  /** Other links that were emailed to the user stop working too. */
  async invalidateAll(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() },
    });
  }

  async deleteCreatedBefore(cutoff: Date): Promise<number> {
    const { count } = await this.prisma.passwordResetToken.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    return count;
  }
}
