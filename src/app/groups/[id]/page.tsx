import Link from "next/link";
import { notFound } from "next/navigation";
import { loadGroupPage } from "../../../server/group-view.ts";
import { Planner } from "../../planner.tsx";
import { GroupAdmin } from "./group-admin.tsx";

export const dynamic = "force-dynamic";

export default async function GroupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const page = await loadGroupPage(id);
  if (!page) notFound();
  const { group, members, invites, state, mine } = page;
  return (
    <main className="space-y-8">
      <div>
        <p className="text-sm">
          <Link href="/" className="underline">
            All groups
          </Link>
        </p>
        <h1 className="text-3xl font-bold tracking-tight">{group.name}</h1>
      </div>
      <GroupAdmin
        groupId={group.id}
        isOrganizer={group.isOrganizer}
        memberCap={group.memberCap}
        members={members}
        invites={invites.map((invite) => ({
          id: invite.id,
          expiresAt: invite.expiresAt.toISOString(),
        }))}
      />
      <Planner
        // Starts over with fresh data when the friends changed on the server,
        // for example after the organizer removes a member.
        key={state.friendNames.join("\n")}
        groupId={group.id}
        isOrganizer={group.isOrganizer}
        defaultCity={group.defaultCity}
        mine={mine}
        initial={state}
      />
    </main>
  );
}
