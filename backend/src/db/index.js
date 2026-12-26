import { MemoryStore } from './memoryStore.js';
import { PgStore } from './pgStore.js';

export async function createStore(config, { forceMemory = false } = {}) {
  if (!forceMemory && config.databaseUrl) {
    const pgStore = new PgStore(config.databaseUrl);
    await pgStore.init(config);
    console.log('[DB] Connected to PostgreSQL via pg');
    return pgStore;
  }

  const memStore = new MemoryStore();
  await memStore.init(config);
  if (!forceMemory) {
    console.log('[DB] DATABASE_URL not set — running with in-memory store (set DATABASE_URL for PostgreSQL)');
  }
  return memStore;
}
