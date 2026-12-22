import { readFileSync } from 'node:fs';
import { Injectable } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { AppError } from '../common/app-error.js';

/** argon2id (the library's default algorithm) with ADR-0008's cost settings. */
const ARGON2 = { memoryCost: 19 * 1024, timeCost: 2, parallelism: 1 };

@Injectable()
export class PasswordService {
  private readonly common = loadCommonPasswords();
  private decoy: Promise<string> | undefined;

  hash(password: string): Promise<string> {
    return hash(password, ARGON2);
  }

  /**
   * Checks a password. With no hash (unknown user) it still does the same amount of work, so the
   * response time doesn't reveal whether an account exists.
   */
  async matches(password: string, passwordHash: string | undefined): Promise<boolean> {
    this.decoy ??= this.hash('decoy for unknown accounts');
    const valid = await verify(passwordHash ?? (await this.decoy), password);
    return valid && passwordHash !== undefined;
  }

  assertNotCommon(password: string): void {
    if (!this.common.has(password.toLowerCase())) return;
    throw new AppError('VALIDATION_FAILED', {
      errors: [{ path: 'password', message: 'This password is too common. Choose another one.' }],
    });
  }
}

function loadCommonPasswords(): ReadonlySet<string> {
  const text = readFileSync(new URL('./common-passwords.txt', import.meta.url), 'utf8');
  return new Set(text.split(/\r?\n/).filter((line) => line && !line.startsWith('# ')));
}
