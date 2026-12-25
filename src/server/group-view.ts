import "server-only";
import type { PublicState } from "../public-state.ts";
import { getDb } from "./db.ts";
import {
  type GroupDetail,
  getGroupForMember,
  type InviteSummary,
  listInvites,
  listMembers,
  type MemberName,
} from "./groups.ts";
import { ensureTrip, publicState } from "./repo.ts";
import { requireUser } from "./session.ts";

export interface GroupPage {
  group: GroupDetail;
  members: MemberName[];
  // Empty for anyone but the organizer.
  invites: InviteSummary[];
  state: PublicState;
}

// Everything the group page shows. Undefined when the user is not in the
// group, which is the same as when the group does not exist. Members get
// names only, never emails.
export async function loadGroupPage(
  groupId: string,
): Promise<GroupPage | undefined> {
  const user = await requireUser(`/groups/${encodeURIComponent(groupId)}`);
  const db = await getDb();
  const group = await getGroupForMember(db, user.id, groupId);
  if (!group) return undefined;
  const [members, invites, trip] = await Promise.all([
    listMembers(db, user.id, groupId),
    listInvites(db, user.id, groupId),
    ensureTrip(db, group.id),
  ]);
  return {
    group,
    members: members ?? [],
    invites,
    state: await publicState(db, trip),
  };
}
