import "server-only";
import { eq } from "drizzle-orm";
import type { PublicAiSuggestions } from "../../public-state.ts";
import type { Db } from "../db.ts";
import { aiAgeConfirmations } from "../schema.ts";
import {
  type AiSettings,
  readAiSettings,
  unavailableReason,
} from "./config.ts";

export async function hasConfirmedAge(
  db: Db,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .select({ userId: aiAgeConfirmations.userId })
    .from(aiAgeConfirmations)
    .where(eq(aiAgeConfirmations.userId, userId));
  return rows.length > 0;
}

// What the page needs to show the button or the reason it is missing. It says
// nothing about how much of any limit is used.
export async function aiPublicStatus(
  db: Db,
  userId: string | undefined,
  settings: AiSettings = readAiSettings(),
): Promise<PublicAiSuggestions> {
  const message = unavailableReason(settings);
  return {
    available: message === null,
    message,
    needsAgeConfirmation:
      message === null && userId !== undefined
        ? !(await hasConfirmedAge(db, userId))
        : false,
  };
}
