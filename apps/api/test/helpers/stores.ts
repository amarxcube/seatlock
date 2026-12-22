/** The current test file's own Postgres database and Redis database; set by setup-file.ts. */
export interface Stores extends Record<string, string> {
  DATABASE_URL: string;
  REDIS_URL: string;
}

let current: Stores | undefined;

export function setStores(stores: Stores): void {
  current = stores;
}

export function stores(): Stores {
  if (!current) throw new Error('setup-file.ts has not run');
  return current;
}
