import { type ChildProcess, spawn } from 'node:child_process';

/** Runs `node <args>` to completion; resolves with its exit code (1 if killed by a signal). */
export function runNode(args: string[]): Promise<number> {
  return exitOf(spawn(process.execPath, args, { stdio: 'inherit' }));
}

/**
 * Runs several `node <args>` processes as one unit. As soon as any of them exits, the rest get
 * SIGTERM, so a crashed worker takes the container down (and gets restarted) instead of going
 * unnoticed. Resolves once all have exited, with the exit code of the first one to stop.
 * Aborting `stop` shuts everything down gracefully; the code is then 0.
 */
export async function runTogether(commands: string[][], stop: AbortSignal): Promise<number> {
  const children = commands.map((args) => spawn(process.execPath, args, { stdio: 'inherit' }));
  const exits = children.map(exitOf);
  const stopAll = () => children.forEach((child) => child.kill('SIGTERM'));

  if (stop.aborted) stopAll();
  else stop.addEventListener('abort', stopAll, { once: true });

  const first = await Promise.race(exits);
  const requested = stop.aborted;
  stopAll();
  await Promise.all(exits);
  return requested ? 0 : first;
}

function exitOf(child: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });
}
