import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { Redis } from 'ioredis';
import { inject } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { setStores } from './helpers/stores.js';

// Gives each test file its own copy of the migrated database and its own Redis database. Test
// files run in parallel, and their workers would otherwise pick up each other's outbox rows and jobs.

const template = new URL(inject('templateDatabaseUrl'));
const name = `test_${randomUUID().replaceAll('-', '')}`;
const at = (database: string) =>
  Object.assign(new URL(template), { pathname: `/${database}` }).href;

const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: at('postgres') }) });
// Identifiers can't be query parameters; both names are generated, not user input.
await admin.$executeRawUnsafe(
  `CREATE DATABASE "${name}" TEMPLATE "${template.pathname.slice(1)}" STRATEGY WAL_LOG`,
);
await admin.$disconnect();

// Redis has 16 databases; the pool ID is unique among the files running at the same time.
const redisUrl = `${inject('redisUrl')}/${(Number(process.env.VITEST_POOL_ID) % 15) + 1}`;
const redis = new Redis(redisUrl);
await redis.flushdb();
redis.disconnect();

setStores({ DATABASE_URL: at(name), REDIS_URL: redisUrl });
