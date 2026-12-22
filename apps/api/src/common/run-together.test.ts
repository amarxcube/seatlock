import { describe, expect, it } from 'vitest';
import { runNode, runTogether } from './run-together.js';

const FOREVER = ['-e', 'setInterval(() => {}, 1000)'];
const exitWith = (code: number) => ['-e', `process.exit(${code})`];

describe('runNode', () => {
  it('resolves with the exit code', async () => {
    expect(await runNode(exitWith(0))).toBe(0);
    expect(await runNode(exitWith(3))).toBe(3);
  });
});

// Each test would time out if the long-running process were left behind.
describe('runTogether', () => {
  it('stops the others when one process crashes, and reports its exit code', async () => {
    const code = await runTogether([FOREVER, exitWith(7)], new AbortController().signal);
    expect(code).toBe(7);
  });

  // On Windows SIGTERM always kills, so this only proves something on Linux (CI).
  it('kills a process that ignores SIGTERM once the grace period is over', async () => {
    const stubborn = ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"];
    const crashSoon = ['-e', 'setTimeout(() => process.exit(7), 1000)'];
    const code = await runTogether([stubborn, crashSoon], new AbortController().signal, 200);
    expect(code).toBe(7);
  });

  it('stops every process and reports success when asked to stop', async () => {
    const stop = new AbortController();
    const running = runTogether([FOREVER, FOREVER], stop.signal);
    stop.abort();
    expect(await running).toBe(0);
  });
});
