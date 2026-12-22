import { Injectable } from '@nestjs/common';
import type { UpdateMeRequest } from '@seatlock/shared';
import { AppError } from '../common/app-error.js';
import { Prisma, type User } from '../generated/prisma/client.js';
import { UsersRepository } from './users.repository.js';

const UNIQUE_VIOLATION = 'P2002';

@Injectable()
export class UsersService {
  constructor(private readonly users: UsersRepository) {}

  async create(data: { email: string; passwordHash: string; name: string }): Promise<User> {
    try {
      return await this.users.create(data);
    } catch (error) {
      // The unique index decides, so two simultaneous sign-ups can't both succeed.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === UNIQUE_VIOLATION
      ) {
        throw new AppError('EMAIL_TAKEN');
      }
      throw error;
    }
  }

  findById(id: string): Promise<User | null> {
    return this.users.findById(id);
  }

  findByEmail(email: string): Promise<User | null> {
    return this.users.findByEmail(email);
  }

  /** The signed-in user. The account can disappear while an access token is still valid. */
  async getCurrent(id: string): Promise<User> {
    const user = await this.users.findById(id);
    if (!user) throw new AppError('UNAUTHENTICATED');
    return user;
  }

  async updateProfile(id: string, changes: UpdateMeRequest): Promise<User> {
    await this.getCurrent(id);
    return this.users.update(id, changes);
  }

  /**
   * Every change to a user's sessions or password takes this lock first and reads tokens only
   * afterwards. Otherwise a refresh still in progress could leave a working token behind after a
   * logout or password reset.
   */
  lock(id: string, tx: Prisma.TransactionClient): Promise<User | null> {
    return this.users.lock(id, tx);
  }

  async setPasswordHash(
    id: string,
    passwordHash: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.users.update(id, { passwordHash }, tx);
  }
}
