/**
 * Creates the test accounts from docs/database.md §8. Safe to run again: it updates them in place.
 * In production mode (which includes staging) it only runs when SEED_ON_START is on, and with
 * SEED_PASSWORD instead of the documented password.
 */
import { loadConfigOrExit } from './config/env.js';
import { PrismaService } from './prisma/prisma.service.js';
import { SEED_USERS, seedUsers } from './seed-users.js';

const LOCAL_PASSWORD = 'Password123!';

const config = loadConfigOrExit();
if (config.NODE_ENV === 'production' && !config.SEED_ON_START) {
  process.stderr.write('Refusing to seed: NODE_ENV is production and SEED_ON_START is off.\n');
  process.exit(1);
}

const prisma = new PrismaService(config);
try {
  await seedUsers(prisma, config.SEED_PASSWORD ?? LOCAL_PASSWORD);
  process.stdout.write(`Seeded ${SEED_USERS.length} test accounts.\n`);
} finally {
  await prisma.$disconnect();
}
