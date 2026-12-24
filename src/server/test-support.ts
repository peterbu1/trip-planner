import "server-only";
import type { Db } from "./db.ts";
import { createGroup } from "./groups.ts";
import { user } from "./schema.ts";

// Adds a made-up user, so tests can own groups. Not used by the app.
export async function insertUser(
  db: Db,
  id: string,
  name = `User ${id}`,
): Promise<void> {
  await db.insert(user).values({ id, name, email: `${id}@example.test` });
}

// Makes a group the user organizes and returns its id. Not used by the app.
export async function insertGroup(
  db: Db,
  organizerId: string,
  name = "Test group",
): Promise<string> {
  const created = await createGroup(db, organizerId, name);
  if (!created.ok) throw new Error(created.error);
  return created.group.id;
}
