import Link from "next/link";
import { getDb } from "../server/db.ts";
import { listGroups, needsDisplayName } from "../server/groups.ts";
import { requireUser } from "../server/session.ts";
import { CreateGroup } from "./create-group.tsx";

// Groups live in the database, so this page is built on every request.
export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await requireUser("/");
  const db = await getDb();
  const [groups, needsName] = await Promise.all([
    listGroups(db, user.id),
    needsDisplayName(db, user.id),
  ]);
  return (
    <main className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Trip Planner</h1>
        <p className="mt-1 text-slate-600">
          Group trips that everyone can live with.
        </p>
      </div>
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Your groups</h2>
        {groups.length === 0 ? (
          <p>You are not in a group yet. Create one, or open an invite link.</p>
        ) : (
          <ul aria-label="Your groups" className="space-y-2">
            {groups.map((group) => (
              <li key={group.id}>
                <Link
                  href={`/groups/${group.id}`}
                  className="underline underline-offset-2"
                >
                  {group.name}
                </Link>
                {group.isOrganizer ? " (organizer)" : ""}
              </li>
            ))}
          </ul>
        )}
      </section>
      <CreateGroup needsName={needsName} />
    </main>
  );
}
