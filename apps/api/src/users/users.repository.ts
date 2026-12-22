import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import type { Prisma, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: { email: string; passwordHash: string; name: string }): Promise<User> {
    return this.prisma.user.create({ data: { id: uuidv7(), ...data } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Case-insensitive: the column is citext. */
  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  /**
   * Locks the row until the transaction ends and returns its current values; null if the user is
   * gone. The update changes nothing: it is how Prisma takes a row lock.
   */
  async lock(id: string, tx: Prisma.TransactionClient): Promise<User | null> {
    for (const status of ['active', 'disabled'] as const) {
      const where = { id, status };
      const [user] = await tx.user.updateManyAndReturn({ where, data: { status } });
      if (user) return user;
    }
    return null;
  }

  update(
    id: string,
    data: Prisma.UserUpdateInput,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<User> {
    return tx.user.update({ where: { id }, data });
  }
}
