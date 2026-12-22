import { Injectable } from '@nestjs/common';
import type { LoginRequest, RegisterRequest } from '@seatlock/shared';
import { AppError } from '../common/app-error.js';
import { type ClientInfo, type Session, SessionsService } from '../sessions/sessions.service.js';
import { PasswordService } from '../users/password.service.js';
import { UsersService } from '../users/users.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly sessions: SessionsService,
  ) {}

  async register(input: RegisterRequest, client: ClientInfo): Promise<Session> {
    this.passwords.assertNotCommon(input.password);
    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.users.create({ email: input.email, name: input.name, passwordHash });
    return this.sessions.start(user, client);
  }

  async login(input: LoginRequest, client: ClientInfo): Promise<Session> {
    const user = await this.users.findByEmail(input.email);
    const valid = await this.passwords.matches(input.password, user?.passwordHash);
    if (!user || !valid) throw new AppError('INVALID_CREDENTIALS');
    // Only after the password check, so it doesn't reveal that the account exists.
    if (user.status !== 'active') throw new AppError('ACCOUNT_DISABLED');
    return this.sessions.start(user, client);
  }
}
