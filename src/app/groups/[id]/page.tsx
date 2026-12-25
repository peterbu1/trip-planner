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
    <main>
      <Planner
        // Starts over with fresh data when the friends changed on the server,
        // for example after the organizer removes a member.
        key={state.friendNames.join("\n")}
        groupId={group.id}
        groupName={group.name}
        memberNames={members.map((member) => member.name)}
        isOrganizer={group.isOrganizer}
        defaultCity={group.defaultCity}
        mine={mine}
        initial={state}
      >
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
      </Planner>
    </main>
  );
}
