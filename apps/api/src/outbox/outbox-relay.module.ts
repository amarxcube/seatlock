import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { EMAIL_QUEUE } from '../notifications/email.queue.js';
import { OutboxModule } from './outbox.module.js';
import { OutboxRelay } from './outbox-relay.js';

/** Worker only. Later phases add queues for tickets and payments and route rows by type. */
@Module({
  imports: [OutboxModule, BullModule.registerQueue({ name: EMAIL_QUEUE })],
  providers: [OutboxRelay],
})
export class OutboxRelayModule {}
