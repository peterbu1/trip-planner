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
  // Where PGlite keeps its files. "memory://" keeps them in memory.
  dataDir?: string;
}

export function chooseKind(options: ConnectOptions): DbKind {
  return options.url ? "postgres" : "pglite";
}

// Opens a database and applies the checked-in migrations.
export async function connect(
  options: ConnectOptions = {},
): Promise<Connection> {
  if (options.url) {
    const client = postgres(options.url, { onnotice: () => {} });
    const db = drizzlePostgres(client, { schema });
    await migratePostgres(db, { migrationsFolder });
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
  globalForDb.tripPlannerDb ??= connect({
    url: process.env.DATABASE_URL || undefined,
    dataDir: process.env.PGLITE_DATA_DIR || undefined,
  }).catch((error: unknown) => {
    // Forget a failed attempt, so the next request tries again.
    globalForDb.tripPlannerDb = undefined;
    throw error;
  });
  return globalForDb.tripPlannerDb.then((connection) => connection.db);
}
