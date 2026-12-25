import "server-only";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { isPooledUrl } from "./auth-config.ts";
import * as schema from "./schema.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export type DbKind = "pglite" | "postgres";

export interface Connection {
  kind: DbKind;
  db: Db;
  close: () => Promise<void>;
}

const migrationsFolder = join(process.cwd(), "src", "server", "migrations");

// Where PGlite keeps its files when nothing else is set.
export const defaultDataDir = ".data/pglite";

export interface ConnectOptions {
  // A PostgreSQL URL. Without one, PGlite is used.
  url?: string;
  // A direct (not pooled) URL used only to run migrations. Defaults to `url`.
  migrationUrl?: string;
  // Where PGlite keeps its files. "memory://" keeps them in memory.
  dataDir?: string;
}

export function chooseKind(options: ConnectOptions): DbKind {
  return options.url ? "postgres" : "pglite";
}

// Neon's pooled address has "-pooler" in the host name. It runs PgBouncer in
// transaction mode, which does not support named prepared statements, so the
// driver must not use them. The pooler does the sharing, so each serverless
// instance needs only a few connections.
export function postgresOptions(
  url: string,
): postgres.Options<Record<string, never>> {
  return {
    onnotice: () => {},
    ...(isPooledUrl(url) ? { prepare: false, max: 5 } : {}),
  };
}

// An arbitrary number used as the lock id.
const migrationLockId = 7_431_001;

// Two instances may start together, and the migrator does not lock. A session
// advisory lock on one dedicated connection makes the second wait until the
// first has finished, and then find nothing left to apply. Session locks need
// a direct connection, hence `migrationUrl`.
async function migrateWithLock(url: string): Promise<void> {
  if (isPooledUrl(url)) {
    throw new Error(
      "DATABASE_URL_UNPOOLED must be set to the direct address when DATABASE_URL is pooled.",
    );
  }
  const client = postgres(url, { onnotice: () => {}, max: 1 });
  try {
    await client`select pg_advisory_lock(${migrationLockId})`;
    try {
      await migratePostgres(drizzlePostgres(client, { schema }), {
        migrationsFolder,
      });
    } finally {
      await client`select pg_advisory_unlock(${migrationLockId})`;
    }
  } finally {
    await client.end();
  }
}

// Opens a database and applies the checked-in migrations.
export async function connect(
  options: ConnectOptions = {},
): Promise<Connection> {
  if (options.url) {
    await migrateWithLock(options.migrationUrl ?? options.url);
    const client = postgres(options.url, postgresOptions(options.url));
    const db = drizzlePostgres(client, { schema });
    return { kind: "postgres", db, close: () => client.end() };
  }
  const dataDir = options.dataDir ?? defaultDataDir;
  // PGlite creates its own folder but not the parents, so a fresh clone
  // without .data/ would fail.
  if (!dataDir.includes("://")) await mkdir(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder });
  return { kind: "pglite", db, close: () => client.close() };
}

// A fresh in-memory database, for tests.
export function connectInMemory(): Promise<Connection> {
  return connect({ dataDir: "memory://" });
}

const globalForDb = globalThis as typeof globalThis & {
  tripPlannerDb?: Promise<Connection>;
};

// One shared connection per server, even when Next reloads modules in dev.
export function getDb(): Promise<Db> {
  if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) {
    return Promise.reject(new Error("DATABASE_URL must be set in production."));
  }
  globalForDb.tripPlannerDb ??= connect({
    url: process.env.DATABASE_URL || undefined,
    migrationUrl: process.env.DATABASE_URL_UNPOOLED || undefined,
    dataDir: process.env.PGLITE_DATA_DIR || undefined,
  }).catch((error: unknown) => {
    // Forget a failed attempt, so the next request tries again.
    globalForDb.tripPlannerDb = undefined;
    throw error;
  });
  return globalForDb.tripPlannerDb.then((connection) => connection.db);
}
