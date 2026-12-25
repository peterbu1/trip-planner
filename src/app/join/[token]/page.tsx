import { redirect } from "next/navigation";
import { signInUrl } from "../../../next-path.ts";
import { getDb } from "../../../server/db.ts";
import {
  memberGroupForInvite,
  needsDisplayName,
} from "../../../server/groups.ts";
import { getUser } from "../../../server/session.ts";
import { JoinForm } from "./join-form.tsx";

export const dynamic = "force-dynamic";

export default async function JoinPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const user = await getUser();
  // Signed out: sign in, then come back to this link.
  if (!user) redirect(signInUrl(`/join/${encodeURIComponent(token)}`));
  const db = await getDb();
  // Already in the group: skip the join step.
  const existing = await memberGroupForInvite(db, user.id, token);
  if (existing) redirect(`/groups/${encodeURIComponent(existing)}`);
  const needsName = await needsDisplayName(db, user.id);
  return (
    <main className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Join a group</h1>
        <p className="mt-1 text-slate-600">
          You have been invited to plan a trip together.
        </p>
      </div>
      <JoinForm token={token} needsName={needsName} />
    </main>
  );
}
