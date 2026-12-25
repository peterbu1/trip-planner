"use client";

import { useState } from "react";
import type { PublicState } from "../public-state.ts";
import {
  type ActionResult,
  chooseWinnerAction,
  clearVoteAction,
  closeVotingAction,
  reopenVotingAction,
  voteAction,
} from "../server/actions.ts";
import { buttonClass, primaryClass, secondaryClass } from "./ui.ts";

// Totals only: who voted for what is never shown. Each member sees their own
// vote.
export function VotingSection({
  groupId,
  isOrganizer,
  state,
  onState,
}: {
  groupId: string;
  isOrganizer: boolean;
  state: PublicState;
  onState: (state: PublicState) => void;
}) {
  const [error, setError] = useState("");
  const { options, voting } = state;
  const winner = options.find((o) => o.id === voting.winnerOptionId);
  const tied = options.filter((o) => voting.tiedOptionIds.includes(o.id));

  async function run(action: Promise<ActionResult>) {
    const result = await action;
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    onState(result.state);
  }

  return (
    <section aria-label="Vote" className="space-y-4">
      <h2 className="text-xl font-semibold">Vote on a destination</h2>
      <p className="text-sm text-slate-700">
        Each member has one vote, and can change it until the organizer closes
        voting. The group sees totals only. An option marked Not workable breaks
        a limit for someone in the group, and can still be voted for.
      </p>
      {options.length === 0 ? (
        <p>Add an option to start voting.</p>
      ) : (
        <ul aria-label="Votes" className="space-y-2">
          {options.map((option) => {
            const mine = voting.myVoteOptionId === option.id;
            return (
              <li
                key={option.id}
                data-testid={`vote-row-${option.destination}`}
                className="flex flex-wrap items-center gap-2 rounded-md border border-slate-300 p-3"
              >
                <span className="font-medium">{option.destination}</span>
                <span data-testid={`votes-${option.destination}`}>
                  {option.votes} {option.votes === 1 ? "vote" : "votes"}
                </span>
                {!option.workable && (
                  <span className="rounded bg-amber-100 px-2 py-1 text-sm font-medium text-amber-900">
                    Not workable
                  </span>
                )}
                {option.isWinner && (
                  <span className="rounded bg-teal-100 px-2 py-1 text-sm font-medium text-teal-900">
                    Winner
                  </span>
                )}
                {mine && <span className="text-sm">Your vote</span>}
                {voting.open && !mine && (
                  <button
                    type="button"
                    aria-label={`Vote for ${option.destination}`}
                    className={`${buttonClass} ${secondaryClass}`}
                    onClick={() => run(voteAction(groupId, option.id))}
                  >
                    Vote
                  </button>
                )}
                {voting.open && mine && (
                  <button
                    type="button"
                    aria-label={`Withdraw vote for ${option.destination}`}
                    className={`${buttonClass} ${secondaryClass}`}
                    onClick={() => run(clearVoteAction(groupId))}
                  >
                    Withdraw vote
                  </button>
                )}
                {isOrganizer &&
                  !voting.open &&
                  voting.winnerOptionId === null &&
                  tied.some((t) => t.id === option.id) && (
                    <button
                      type="button"
                      aria-label={`Pick ${option.destination} as the winner`}
                      className={`${buttonClass} ${primaryClass}`}
                      onClick={() =>
                        run(chooseWinnerAction(groupId, option.id))
                      }
                    >
                      Pick as winner
                    </button>
                  )}
              </li>
            );
          })}
        </ul>
      )}
      <div data-testid="voting-status" className="space-y-2">
        {voting.open ? (
          <p>Voting is open.</p>
        ) : winner ? (
          <p className="font-medium">
            Voting is closed. The winner is {winner.destination}.
          </p>
        ) : (
          <p className="font-medium">
            Voting is closed with a tie.{" "}
            {isOrganizer
              ? "Pick the winner from the tied options."
              : "The organizer will pick the winner."}
          </p>
        )}
        {isOrganizer && voting.open && options.length > 0 && (
          <button
            type="button"
            className={`${buttonClass} ${primaryClass}`}
            onClick={() => run(closeVotingAction(groupId))}
          >
            Close voting
          </button>
        )}
        {isOrganizer && !voting.open && (
          <button
            type="button"
            className={`${buttonClass} ${secondaryClass}`}
            onClick={() => run(reopenVotingAction(groupId))}
          >
            Reopen voting
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
