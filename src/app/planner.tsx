"use client";

import Link from "next/link";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { MyDetails } from "../friend-input.ts";
import { mergeLive } from "../merge-live.ts";
import type { PublicState } from "../public-state.ts";
import {
  type ActionResult,
  clearGroupAction,
  loadSampleGroupAction,
  loadState,
  removeUnlinkedEntryAction,
  setDefaultCityAction,
} from "../server/actions.ts";
import { tripDateLabel } from "../trip-dates.ts";
import { DetailsForm } from "./details-form.tsx";
import { MessageBoard } from "./message-board.tsx";
import { OptionsSection } from "./options.tsx";
import { buttonClass, inputClass, secondaryClass } from "./ui.ts";
import { VotingSection } from "./votes.tsx";

const livePollMs = 15_000;

export function Planner({
  groupId,
  isOrganizer,
  defaultCity,
  mine,
  initial,
  groupName,
  memberNames,
  children,
}: {
  groupName: string;
  // Display names of the members only, not entries without a member.
  memberNames: string[];
  // Group admin, shown last.
  children?: ReactNode;
  groupId: string;
  isOrganizer: boolean;
  defaultCity: string;
  // The signed-in member's own details, if they saved any.
  mine: MyDetails | undefined;
  initial: PublicState;
}) {
  const [state, setState] = useState(initial);
  const shown = useRef(state);
  shown.current = state;
  const [error, setError] = useState("");
  const [cityText, setCityText] = useState(defaultCity);
  const [shownCity, setShownCity] = useState(defaultCity);
  const [cityMessage, setCityMessage] = useState("");
  const { friendNames, unlinked, options } = state;
  // Optional extras from every option, which a member can opt into.
  const optionalItems = options.flatMap((option) =>
    option.costs
      .filter((item) => item.optional)
      .map((item) => ({
        id: item.id,
        name: item.name,
        option: option.destination,
      })),
  );

  // While the page is visible, look for changes to the options, votes and
  // messages about every 15 seconds. Only those are merged in, so a form someone
  // has open or text they are typing is never touched.
  useEffect(() => {
    let stopped = false;
    async function check() {
      if (document.visibilityState !== "visible") return;
      const before = shown.current;
      try {
        const next = await loadState(groupId);
        if (!next || stopped) return;
        // Skip an answer that an action of our own has overtaken: it is older
        // than what the page already shows.
        setState((prev) => (prev === before ? mergeLive(prev, next) : prev));
      } catch {
        // Try again at the next check.
      }
    }
    const timer = setInterval(check, livePollMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [groupId]);

  async function onOrganizerAction(
    action: (groupId: string) => Promise<ActionResult>,
  ) {
    const result = await action(groupId);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setState(result.state);
    setError("");
  }

  async function onRemoveUnlinked(id: number) {
    const result = await removeUnlinkedEntryAction(groupId, id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setState(result.state);
  }

  async function onCitySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCityMessage("");
    const result = await setDefaultCityAction(groupId, cityText);
    if (!result.ok) {
      setCityMessage(result.error);
      return;
    }
    const clean = cityText.trim().replace(/\s+/g, " ");
    setShownCity(clean);
    setCityText(clean);
    setCityMessage("Default city saved.");
  }

  return (
    <div className="space-y-8">
      <header className="space-y-2 rounded-xl bg-teal-700 p-5 text-white">
        <p className="text-sm">
          <Link href="/" className="underline">
            All groups
          </Link>
        </p>
        <h1 className="break-words text-3xl font-bold tracking-tight">
          {groupName}
        </h1>
        <p data-testid="trip-dates" className="text-lg">
          {tripDateLabel(options, state.voting)}
        </p>
        <p data-testid="trip-members">
          <span className="font-semibold">Who is in:</span>{" "}
          {memberNames.join(", ")}
        </p>
      </header>

      <OptionsSection groupId={groupId} state={state} onState={setState} />

      <VotingSection
        groupId={groupId}
        isOrganizer={isOrganizer}
        state={state}
        onState={setState}
      />

      <MessageBoard
        groupId={groupId}
        messages={state.messages}
        onState={setState}
      />

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Your details</h2>
        <p>
          Default starting city:{" "}
          <strong data-testid="default-city">{shownCity}</strong>
        </p>
        {isOrganizer && (
          <form
            onSubmit={onCitySubmit}
            noValidate
            className="flex flex-wrap items-end gap-2"
          >
            <label className="flex flex-col gap-1 font-medium">
              Default city for the group
              <input
                type="text"
                value={cityText}
                onChange={(e) => setCityText(e.target.value)}
                className={inputClass}
              />
            </label>
            <button
              type="submit"
              className={`${buttonClass} ${secondaryClass}`}
            >
              Save default city
            </button>
            {cityMessage && (
              <span data-testid="city-message">{cityMessage}</span>
            )}
          </form>
        )}
        <DetailsForm
          groupId={groupId}
          state={state}
          mine={mine}
          defaultCity={shownCity}
          optionalItems={optionalItems}
          onSaved={setState}
        />
        {error && (
          <p role="alert" className="font-medium text-red-700">
            {error}
          </p>
        )}
        {isOrganizer && (
          <p className="flex flex-wrap gap-2">
            <button
              type="button"
              className={`${buttonClass} ${secondaryClass}`}
              onClick={() => onOrganizerAction(loadSampleGroupAction)}
            >
              Load sample group
            </button>{" "}
            <button
              type="button"
              className={`${buttonClass} ${secondaryClass}`}
              onClick={() => onOrganizerAction(clearGroupAction)}
            >
              Clear group
            </button>
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Group ({friendNames.length})</h2>
        <ul aria-label="Friends" className="list-inside list-disc">
          {friendNames.map((name, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat
            <li key={`${name}-${i}`}>{name}</li>
          ))}
        </ul>
        {unlinked.length > 0 && (
          <>
            <h3 className="font-semibold">Entries not tied to a member</h3>
            <p className="text-sm text-slate-700">
              No one can edit these. The organizer can delete them.
            </p>
            <ul aria-label="Unlinked entries" className="space-y-2">
              {unlinked.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-2"
                >
                  <span>{entry.name} (not a member)</span>
                  {isOrganizer && (
                    <button
                      type="button"
                      aria-label={`Delete entry ${entry.name}`}
                      className={`${buttonClass} ${secondaryClass}`}
                      onClick={() => onRemoveUnlinked(entry.id)}
                    >
                      Delete
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {children}
    </div>
  );
}
