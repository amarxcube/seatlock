/**
 * Free-tier staging only (ADR-0015): applies migrations, seeds test
 * accounts if asked to, then runs the API and the worker as two
 * processes in one container, because Render's free plan has no worker or pre-deploy command.
 * Everywhere else main.ts and worker.ts are started separately.
 */
import { fileURLToPath } from 'node:url';
import { runNode, runTogether } from './common/run-together.js';
import { loadConfigOrExit } from './config/env.js';

const entry = (file: string) => fileURLToPath(new URL(file, import.meta.url));

const config = loadConfigOrExit();
const stop = new AbortController();
process.once('SIGTERM', () => stop.abort());
process.once('SIGINT', () => stop.abort());

const migrated = await runNode(['node_modules/prisma/build/index.js', 'migrate', 'deploy']);
if (migrated !== 0) {
  process.stderr.write('Migrations failed; not starting the API or the worker.\n');
  process.exit(migrated);
}
if (config.SEED_ON_START) {
  const seeded = await runNode([entry('seed.js')]);
  if (seeded !== 0) process.exit(seeded);
}
process.exit(await runTogether([[entry('main.js')], [entry('worker.js')]], stop.signal));
