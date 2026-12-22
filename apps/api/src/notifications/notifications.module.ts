import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { PasswordResetModule } from '../password-reset/password-reset.module.js';
import { EmailProcessor } from './email.processor.js';
import { EMAIL_QUEUE } from './email.queue.js';
import { Mailer } from './mailer.js';

/** Worker only: sends the emails that the outbox relay queues. */
@Module({
  imports: [BullModule.registerQueue({ name: EMAIL_QUEUE }), PasswordResetModule],
  providers: [EmailProcessor, Mailer],
})
export class NotificationsModule {}
