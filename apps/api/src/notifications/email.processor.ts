import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import { type Job, UnrecoverableError } from 'bullmq';
import { z } from 'zod';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';
import type { OutboxType } from '../outbox/outbox.types.js';
import { PasswordResetService } from '../password-reset/password-reset.service.js';
import { EMAIL_QUEUE } from './email.queue.js';
import { Mailer } from './mailer.js';
import { passwordResetEmail } from './password-reset.email.js';

const PasswordResetPayload = z.object({ userId: z.uuid() });

@Processor(EMAIL_QUEUE)
export class EmailProcessor extends WorkerHost {
  private readonly logger = new Logger('Email');

  constructor(
    private readonly passwordReset: PasswordResetService,
    private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    super();
  }

  async process(job: Job): Promise<void> {
    switch (job.name as OutboxType) {
      case 'email.password_reset': {
        const { userId } = PasswordResetPayload.parse(job.data);
        const reset = await this.passwordReset.issue(userId);
        // The account may have been disabled since the request.
        if (reset) await this.mailer.send(passwordResetEmail(reset, this.config.WEB_ORIGIN));
        return;
      }
      default:
        throw new UnrecoverableError(`Unknown email job "${job.name}"`);
    }
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job): void {
    this.logger.log({ jobId: job.id, type: job.name }, 'Email job done');
  }

  /** Only the message: mail errors can carry the recipient and the server's full reply. */
  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error & { code?: string }): void {
    this.logger.error(
      { jobId: job?.id, type: job?.name, attempt: job?.attemptsMade, code: error.code },
      'Email job failed',
    );
  }
}
