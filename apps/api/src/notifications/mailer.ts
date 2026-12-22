import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { APP_CONFIG } from '../config/config.module.js';
import type { AppConfig } from '../config/env.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

@Injectable()
export class Mailer implements OnApplicationShutdown {
  private readonly transport;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.transport = createTransport({
      url: config.SMTP_URL,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(email: Email): Promise<void> {
    await this.transport.sendMail({ from: this.config.MAIL_FROM, ...email });
  }

  onApplicationShutdown(): void {
    this.transport.close();
  }
}
