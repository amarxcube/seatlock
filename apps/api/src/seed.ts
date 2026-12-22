/**
 * Creates the test accounts from docs/database.md §8. Safe to run again: it updates them in place.
 * In production mode (which includes staging) it only runs when SEED_ON_START is on, and with
 * SEED_PASSWORD instead of the documented password.
 */
import type { UserRole } from '@seatlock/shared';
import { loadConfigOrExit } from './config/env.js';
import { PrismaService } from './prisma/prisma.service.js';
import { PasswordService } from './users/password.service.js';

const LOCAL_PASSWORD = 'Password123!';

const USERS: { id: string; email: string; name: string; role: UserRole }[] = [
  { n: 1, email: 'admin', name: 'Ada Admin', role: 'admin' as const },
  { n: 2, email: 'organizer', name: 'Olu Organizer', role: 'organizer' as const },
  ...[1, 2, 3, 4, 5].map((i) => ({
    n: 10 + i,
    email: `customer${i}`,
    name: `Customer ${i}`,
    role: 'customer' as const,
  })),
].map(({ n, email, ...user }) => ({
  id: `01940000-0000-7000-8000-${String(n).padStart(12, '0')}`,
  email: `${email}@seatlock.dev`,
  ...user,
}));

const config = loadConfigOrExit();
if (config.NODE_ENV === 'production' && !config.SEED_ON_START) {
  process.stderr.write('Refusing to seed: NODE_ENV is production and SEED_ON_START is off.\n');
  process.exit(1);
}

const prisma = new PrismaService(config);
try {
  const passwordHash = await new PasswordService().hash(config.SEED_PASSWORD ?? LOCAL_PASSWORD);
  for (const { id, email, name, role } of USERS) {
    // Matched by email: on staging anyone could have registered one of these addresses first.
    const account = { name, role, passwordHash, status: 'active' as const };
    await prisma.user.upsert({
      where: { email },
      create: { id, email, ...account },
      update: account,
    });
  }
  process.stdout.write(`Seeded ${USERS.length} test accounts.\n`);
} finally {
  await prisma.$disconnect();
}
