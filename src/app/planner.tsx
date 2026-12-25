"use client";

import { type FormEvent, useState } from "react";
import { costCategories } from "../cost.ts";
import type { MyDetails } from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import {
  type ActionResult,
  addCostItemAction,
  clearGroupAction,
  editCostItemAction,
  loadSampleGroupAction,
  removeCostItemAction,
  removeUnlinkedEntryAction,
  setDefaultCityAction,
} from "../server/actions.ts";
import type { CostItem } from "../types.ts";
import { DetailsForm } from "./details-form.tsx";
import { buttonClass, inputClass, secondaryClass } from "./ui.ts";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700";

const emptyCost = {
  name: "",
  category: "food",
  amount: "",
  perPerson: false,
  optional: false,
};

function describeItem(item: CostItem): string {
  const who = item.perPerson ? "each person pays" : "split across the group";
  const extra = item.optional ? ", optional" : "";
  return `${item.name} (${item.category}): $${item.amount}, ${who}${extra}`;
}

export function Planner({
  groupId,
  isOrganizer,
  defaultCity,
  mine,
  initial,
}: {
  groupId: string;
  isOrganizer: boolean;
  defaultCity: string;
  // The signed-in member's own details, if they saved any.
  mine: MyDetails | undefined;
  initial: PublicState;
}) {
  const [state, setState] = useState(initial);
  const [error, setError] = useState("");
  const [cost, setCost] = useState(emptyCost);
  const [editing, setEditing] = useState<number | undefined>();
  const [costError, setCostError] = useState("");
  const [cityText, setCityText] = useState(defaultCity);
  const [shownCity, setShownCity] = useState(defaultCity);
  const [cityMessage, setCityMessage] = useState("");
  const { friendNames, plans, blockers, costItems, unlinked } = state;
  const optionalItems = costItems.filter((item) => item.optional);

  async function onCostSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result =
      editing === undefined
        ? await addCostItemAction(groupId, cost)
        : await editCostItemAction(groupId, editing, cost);
    if (!result.ok) {
      setCostError(result.error);
      return;
    }
    setCostError("");
    setState(result.state);
    setCost(emptyCost);
    setEditing(undefined);
  }

  async function onRemoveCost(id: number) {
    const result = await removeCostItemAction(groupId, id);
    if (!result.ok) {
      setCostError(result.error);
      return;
    }
    setCostError("");
    setState(result.state);
    if (editing === id) {
      setCost(emptyCost);
      setEditing(undefined);
    }
  }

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

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Trip costs</h2>
        <p className="text-sm text-slate-700">
          Type in extras such as travel, food and activities. A shared amount is
          the total for the group. A per-person amount is what each person pays.
        </p>
        <ul aria-label="Trip cost list" className="space-y-2">
          {costItems.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-2 rounded-md border border-slate-300 p-2"
            >
              <span>{describeItem(item)}</span>
              <button
                type="button"
                aria-label={`Edit ${item.name}`}
                className={`${buttonClass} ${secondaryClass}`}
                onClick={() => {
                  setEditing(item.id);
                  setCostError("");
                  setCost({
                    name: item.name,
                    category: item.category,
                    amount: String(item.amount),
                    perPerson: item.perPerson,
                    optional: item.optional,
                  });
                }}
              >
                Edit
              </button>
              <button
                type="button"
                aria-label={`Remove ${item.name}`}
                className={`${buttonClass} ${secondaryClass}`}
                onClick={() => onRemoveCost(item.id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        <form onSubmit={onCostSubmit} noValidate className="space-y-4">
          <p>
            <label className="flex flex-col gap-1 font-medium">
              Cost item
              <input
                type="text"
                value={cost.name}
                onChange={(e) => setCost({ ...cost, name: e.target.value })}
                className={inputClass}
              />
            </label>
          </p>
          <p>
            <label className="flex flex-col gap-1 font-medium">
              Category
              <select
                value={cost.category}
                onChange={(e) => setCost({ ...cost, category: e.target.value })}
                className={inputClass}
              >
                {costCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </p>
          <p>
            <label className="flex flex-col gap-1 font-medium">
              Amount
              <input
                type="text"
                inputMode="decimal"
                value={cost.amount}
                onChange={(e) => setCost({ ...cost, amount: e.target.value })}
                className={inputClass}
              />
            </label>
          </p>
          <p className="flex flex-wrap gap-4">
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={cost.perPerson}
                onChange={(e) =>
                  setCost({ ...cost, perPerson: e.target.checked })
                }
                className={`size-5 accent-teal-700 ${focus}`}
              />
              Paid by each person
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={cost.optional}
                onChange={(e) =>
                  setCost({ ...cost, optional: e.target.checked })
                }
                className={`size-5 accent-teal-700 ${focus}`}
              />
              Optional
            </label>
          </p>
          {costError && (
            <p role="alert" className="font-medium text-red-700">
              {costError}
            </p>
          )}
          <p className="flex flex-wrap gap-2">
            <button
              type="submit"
              className={`${buttonClass} bg-teal-700 text-white hover:bg-teal-800`}
            >
              {editing === undefined ? "Add cost" : "Save cost"}
            </button>
            {editing !== undefined && (
              <button
                type="button"
                className={`${buttonClass} ${secondaryClass}`}
                onClick={() => {
                  setEditing(undefined);
                  setCost(emptyCost);
                  setCostError("");
                }}
              >
                Cancel edit
              </button>
            )}
          </p>
        </form>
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

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Plans</h2>
        {blockers.length > 0 && (
          <section aria-label="No plan">
            <pre className="rounded-md border border-slate-300 bg-slate-50 p-3 text-sm whitespace-pre-wrap">
              {blockers.join("\n")}
            </pre>
          </section>
        )}
        <ol aria-label="Plans" className="space-y-3">
          {plans.map((plan) => (
            <li
              key={`${plan.stay}-${plan.weekend}`}
              className="rounded-md border border-slate-300 p-3"
            >
              <strong>{plan.stay}</strong>, {plan.weekend}, $
              {plan.pricePerPerson} each
              <ul className="mt-1 list-inside list-disc text-sm text-slate-700">
                {plan.compromises.map(({ name, missing }) => (
                  <li key={name}>
                    {name} goes without: {missing.join(", ")}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
