import type { UserRole } from '@seatlock/shared';
import type { PrismaService } from './prisma/prisma.service.js';
import { RefreshTokenRepository } from './sessions/refresh-token.repository.js';
import { PasswordService } from './users/password.service.js';

const account = (n: number, email: string, name: string, role: UserRole) => ({
  id: `01940000-0000-7000-8000-${String(n).padStart(12, '0')}`,
  email: `${email}@seatlock.dev`,
  name,
  role,
});

/** The test accounts in docs/database.md §8. */
export const SEED_USERS = [
  account(1, 'admin', 'Ada Admin', 'admin'),
  account(2, 'organizer', 'Olu Organizer', 'organizer'),
  ...[1, 2, 3, 4, 5].map((i) => account(10 + i, `customer${i}`, `Customer ${i}`, 'customer')),
];

/** Creates the test accounts, or resets their name, role, password and status. */
export async function seedUsers(prisma: PrismaService, password: string): Promise<void> {
  const refreshTokens = new RefreshTokenRepository(prisma);
  const passwordHash = await new PasswordService().hash(password);
  for (const { id, email, name, role } of SEED_USERS) {
    // Matched by email: on staging anyone could have registered one of these addresses first.
    const values = { name, role, passwordHash, status: 'active' as const };
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { email },
        create: { id, email, ...values },
        update: values,
      });
      // Whoever did must not stay logged in to what is now a test account, perhaps an admin.
      if (user.id !== id) await refreshTokens.revokeAllForUser(user.id, tx);
    });
  }
}
