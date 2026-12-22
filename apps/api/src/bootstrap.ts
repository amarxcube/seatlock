import type { NextFunction, Request, Response } from 'express';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { API_PREFIX } from '@seatlock/shared';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { ProblemDetailsFilter } from './common/problem.filter.js';
import { REQUEST_ID_HEADER } from './common/request-id.js';
import { ZodValidationPipe } from './common/zod-validation.pipe.js';
import type { AppConfig } from './config/env.js';
import { mountContractDocs } from './docs/contract.js';

/** Builds the HTTP app with every cross-cutting concern; shared by main.ts and the tests. */
export async function createApp(config: AppConfig): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bufferLogs: true,
  });
  return configureApp(app, config);
}

/** Separate from createApp so tests can add their own routes to the real app. */
export function configureApp(
  app: NestExpressApplication,
  config: AppConfig,
): NestExpressApplication {
  app.useLogger(app.get(Logger));
  app.set('trust proxy', config.TRUSTED_PROXIES);
  // TEMPORARY, remove once rate limits on staging are fixed: shows a caller that asks for it which
  // addresses its own request arrived with. Render doesn't document them.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.get('X-Debug-Client')) {
      const seen = {
        ip: req.ip,
        socket: req.socket.remoteAddress,
        forwardedFor: req.get('X-Forwarded-For'),
        cfConnectingIp: req.get('CF-Connecting-IP'),
        trueClientIp: req.get('True-Client-IP'),
        trustedProxies: config.TRUSTED_PROXIES.length,
      };
      res.setHeader('X-Debug-Client', JSON.stringify(seen));
    }
    next();
  });
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: config.WEB_ORIGIN,
    credentials: true,
    exposedHeaders: [
      REQUEST_ID_HEADER,
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
    ],
  });
  app.setGlobalPrefix(API_PREFIX.slice(1));
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.useGlobalPipes(new ZodValidationPipe());
  app.enableShutdownHooks();
  mountContractDocs(app);
  return app;
}
