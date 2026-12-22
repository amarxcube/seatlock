import { Injectable, Logger } from '@nestjs/common';
import { OutboxService } from '../outbox/outbox.service.js';
import { PasswordResetService } from '../password-reset/password-reset.service.js';
import { SessionsService } from '../sessions/sessions.service.js';

/** The daily clean-up of data past its retention period (docs/database.md §9). */
@Injectable()
export class CleanupService {
  private readonly logger = new Logger('Cleanup');

  constructor(
    private readonly sessions: SessionsService,
    private readonly passwordReset: PasswordResetService,
    private readonly outbox: OutboxService,
  ) {}

  async run(): Promise<void> {
    const deleted = {
      refreshTokens: await this.sessions.deleteOld(),
      passwordResetTokens: await this.passwordReset.deleteOld(),
      outboxRows: await this.outbox.deleteOld(),
    };
    this.logger.log({ deleted }, 'Old data removed');
  }
}
