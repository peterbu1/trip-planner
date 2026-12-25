"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import {
  createInviteAction,
  removeMemberAction,
  revokeInviteAction,
  type SimpleResult,
  setMemberCapAction,
} from "../../../server/actions.ts";
import {
  buttonClass,
  inputClass,
  primaryClass,
  secondaryClass,
} from "../../ui.ts";

export interface MemberName {
  id?: string;
  name: string;
  isOrganizer: boolean;
  filledIn: boolean;
}

export interface InviteRow {
  id: string;
  expiresAt: string;
}

const dayMs = 24 * 60 * 60 * 1000;

function dateInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function GroupAdmin({
  groupId,
  isOrganizer,
  memberCap,
  members,
  invites,
}: {
  groupId: string;
  isOrganizer: boolean;
  memberCap: number | null;
  members: MemberName[];
  invites: InviteRow[];
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [newLink, setNewLink] = useState("");
  const [capText, setCapText] = useState(
    memberCap === null ? "" : String(memberCap),
  );
  const [defaultDate] = useState(() =>
    dateInput(new Date(Date.now() + 7 * dayMs)),
  );
  const [date, setDate] = useState(defaultDate);

  async function run(action: () => Promise<SimpleResult>) {
    const result = await action();
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    router.refresh();
  }

  async function onCreateLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Left alone, the link lasts exactly seven days. A picked date lasts to
    // the end of that day.
    const expiresAt =
      date === defaultDate ? undefined : new Date(`${date}T23:59:59`);
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      setError("Pick an expiry date in the future.");
      return;
    }
    const result = await createInviteAction(groupId, expiresAt?.toISOString());
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setNewLink(`${window.location.origin}${result.path}`);
    router.refresh();
  }

  return (
    <div className="space-y-8">
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Members ({members.length})</h2>
        <ul aria-label="Members" className="space-y-2">
          {members.map((member) => (
            <li
              key={member.id ?? member.name}
              className="flex flex-wrap items-center gap-2"
            >
              <span>
                {member.name || "Unnamed"}
                {member.isOrganizer ? " (organizer)" : ""}
              </span>
              <span className="text-sm text-slate-700">
                {member.filledIn ? "Details filled in" : "Details not yet"}
              </span>
              {isOrganizer && member.id && !member.isOrganizer ? (
                <button
                  type="button"
                  aria-label={`Remove member ${member.name}`}
                  className={`${buttonClass} ${secondaryClass}`}
                  onClick={() =>
                    run(() => removeMemberAction(groupId, member.id as string))
                  }
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {memberCap !== null && (
          <p className="text-sm text-slate-700">Limit: {memberCap} members.</p>
        )}
      </section>

      {isOrganizer && (
        <>
          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Member limit</h2>
            <form
              noValidate
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const trimmed = capText.trim();
                run(() =>
                  setMemberCapAction(
                    groupId,
                    trimmed === "" ? null : Number(trimmed),
                  ),
                );
              }}
            >
              <label className="flex flex-col gap-1 font-medium">
                Most members (empty for no limit)
                <input
                  type="text"
                  inputMode="numeric"
                  value={capText}
                  onChange={(e) => setCapText(e.target.value)}
                  className={inputClass}
                />
              </label>
              <button
                type="submit"
                className={`${buttonClass} ${secondaryClass}`}
              >
                Save limit
              </button>
            </form>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">Invite links</h2>
            <form
              onSubmit={onCreateLink}
              noValidate
              className="flex flex-wrap items-end gap-2"
            >
              <label className="flex flex-col gap-1 font-medium">
                Expires on
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className={inputClass}
                />
              </label>
              <button
                type="submit"
                className={`${buttonClass} ${primaryClass}`}
              >
                Create invite link
              </button>
            </form>
            {newLink && (
              <p>
                New link, shown once:{" "}
                <code data-testid="new-invite-link" className="break-all">
                  {newLink}
                </code>
              </p>
            )}
            <ul aria-label="Invite links" className="space-y-2">
              {invites.map((invite) => (
                <li
                  key={invite.id}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span>Expires {invite.expiresAt.slice(0, 10)}</span>
                  <button
                    type="button"
                    aria-label={`Revoke link expiring ${invite.expiresAt.slice(0, 10)}`}
                    className={`${buttonClass} ${secondaryClass}`}
                    onClick={() =>
                      run(() => revokeInviteAction(groupId, invite.id))
                    }
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {error && (
        <p role="alert" className="font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
