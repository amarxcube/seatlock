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
   * Locks the row until the transaction ends, if the password and status are still the ones in
   * `user`; false if they aren't. The update changes nothing: it is how Prisma takes a row lock.
   */
  async lockIfUnchanged(user: User, tx: Prisma.TransactionClient): Promise<boolean> {
    const { id, passwordHash, status } = user;
    const { count } = await tx.user.updateMany({
      where: { id, passwordHash, status },
      data: { status },
    });
    return count === 1;
  }

  update(
    id: string,
    data: Prisma.UserUpdateInput,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<User> {
    return tx.user.update({ where: { id }, data });
  }
}
