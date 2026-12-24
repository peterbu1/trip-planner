import "server-only";
import type { Db } from "./db.ts";
import { user } from "./schema.ts";

// Adds a made-up user, so tests can own trips. Not used by the app.
export async function insertUser(db: Db, id: string): Promise<void> {
  await db
    .insert(user)
    .values({ id, name: `User ${id}`, email: `${id}@example.test` });
}
