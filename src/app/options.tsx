"use client";

import { type FormEvent, type ReactNode, useState } from "react";
import { costCategories } from "../cost.ts";
import { safeLink } from "../option-input.ts";
import type {
  PublicCost,
  PublicOption,
  PublicState,
  PublicStay,
  PublicTravel,
} from "../public-state.ts";
import {
  type ActionResult,
  addCostItemAction,
  addListingAction,
  addOptionAction,
  addStayAction,
  addTravelAction,
  editCostItemAction,
  editOptionAction,
  editStayAction,
  editTravelAction,
  removeCostItemAction,
  removeOptionAction,
  removeStayAction,
  removeTravelAction,
  suggestDestinationsAction,
} from "../server/actions.ts";
import type { Plan } from "../solver.ts";
import {
  buttonClass,
  focus,
  inputClass,
  primaryClass,
  secondaryClass,
} from "./ui.ts";

const small = `${buttonClass} ${secondaryClass}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the input is passed in as children
    <label className="flex flex-col gap-1 font-medium">
      {label}
      {children}
    </label>
  );
}

function Alert({ text }: { text: string }) {
  return text === "" ? null : (
    <p role="alert" className="font-medium text-red-700">
      {text}
    </p>
  );
}

const money = (n: number) => `$${n}`;

// A safe link to show, or plain text when it is not an http or https link.
export function ListingLink({ href }: { href: string | null }) {
  const safe = safeLink(href);
  if (safe === undefined) return null;
  return (
    <a
      href={safe}
      rel="noopener noreferrer"
      target="_blank"
      className="break-all text-teal-800 underline"
    >
      Open listing
    </a>
  );
}

// Runs an action and passes its new state up, or keeps its error to show.
function useRunner(onState: (state: PublicState) => void) {
  const [error, setError] = useState("");
  async function run(action: Promise<ActionResult>): Promise<boolean> {
    const result = await action;
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setError("");
    onState(result.state);
    return true;
  }
  return { error, setError, run };
}

// ---- Option form ---------------------------------------------------------

const emptyOption = { destination: "", startDate: "", endDate: "", styles: "" };

function OptionForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  error,
}: {
  initial: typeof emptyOption;
  submitLabel: string;
  onSubmit: (value: typeof emptyOption) => Promise<boolean>;
  onCancel?: () => void;
  error: string;
}) {
  const [value, setValue] = useState(initial);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSubmit(value)) setValue(emptyOption);
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <Field label="Destination">
        <input
          type="text"
          value={value.destination}
          onChange={(e) => setValue({ ...value, destination: e.target.value })}
          className={inputClass}
        />
      </Field>
      <div className="flex flex-wrap gap-3">
        <Field label="Start date">
          <input
            type="date"
            value={value.startDate}
            onChange={(e) => setValue({ ...value, startDate: e.target.value })}
            className={inputClass}
          />
        </Field>
        <Field label="End date">
          <input
            type="date"
            value={value.endDate}
            onChange={(e) => setValue({ ...value, endDate: e.target.value })}
            className={inputClass}
          />
        </Field>
      </div>
      <Field label="Styles (optional, separate with commas)">
        <input
          type="text"
          value={value.styles}
          onChange={(e) => setValue({ ...value, styles: e.target.value })}
          className={inputClass}
        />
      </Field>
      <Alert text={error} />
      <p className="flex flex-wrap gap-2">
        <button type="submit" className={`${buttonClass} ${primaryClass}`}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className={small} onClick={onCancel}>
            Cancel
          </button>
        )}
      </p>
    </form>
  );
}

// ---- Stays ---------------------------------------------------------------

const emptyStay = {
  kind: "estimate",
  name: "",
  priceLow: "",
  priceHigh: "",
  totalPrice: "",
  link: "",
  beds: "",
  amenities: "",
};

function StayForm({
  initial,
  submitLabel,
  listingOnly,
  onSubmit,
  onCancel,
  error,
}: {
  initial: typeof emptyStay;
  submitLabel: string;
  // Adding the real listing to an estimate: no estimate fields.
  listingOnly?: boolean;
  onSubmit: (value: typeof emptyStay) => Promise<boolean>;
  onCancel?: () => void;
  error: string;
}) {
  const [value, setValue] = useState(initial);
  const set = (change: Partial<typeof emptyStay>) =>
    setValue({ ...value, ...change });
  const isEstimate = !listingOnly && value.kind === "estimate";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSubmit(value)) setValue(emptyStay);
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      {!listingOnly && (
        <Field label="Stay type">
          <select
            value={value.kind}
            onChange={(e) => set({ kind: e.target.value })}
            className={inputClass}
          >
            <option value="estimate">Estimate (a price range)</option>
            <option value="listing">Listing (a real place)</option>
          </select>
        </Field>
      )}
      <Field label="Stay name">
        <input
          type="text"
          value={value.name}
          onChange={(e) => set({ name: e.target.value })}
          className={inputClass}
        />
      </Field>
      {isEstimate ? (
        <div className="flex flex-wrap gap-3">
          <Field label="Low price">
            <input
              type="text"
              inputMode="decimal"
              value={value.priceLow}
              onChange={(e) => set({ priceLow: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="High price">
            <input
              type="text"
              inputMode="decimal"
              value={value.priceHigh}
              onChange={(e) => set({ priceHigh: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Field label="Total price">
            <input
              type="text"
              inputMode="decimal"
              value={value.totalPrice}
              onChange={(e) => set({ totalPrice: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Listing link">
            <input
              type="url"
              value={value.link}
              onChange={(e) => set({ link: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Field label={isEstimate ? "Beds (if known)" : "Beds"}>
          <input
            type="text"
            inputMode="numeric"
            value={value.beds}
            onChange={(e) => set({ beds: e.target.value })}
            className={inputClass}
          />
        </Field>
        <Field
          label={
            isEstimate
              ? "Amenities (if known, separate with commas)"
              : "Amenities (separate with commas)"
          }
        >
          <input
            type="text"
            value={value.amenities}
            onChange={(e) => set({ amenities: e.target.value })}
            className={inputClass}
          />
        </Field>
      </div>
      <Alert text={error} />
      <p className="flex flex-wrap gap-2">
        <button type="submit" className={`${buttonClass} ${primaryClass}`}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className={small} onClick={onCancel}>
            Cancel
          </button>
        )}
      </p>
    </form>
  );
}

function stayText(stay: PublicStay): string {
  const price = stay.estimate
    ? `Estimate ${money(stay.priceLow ?? stay.priceHigh)} to ${money(stay.priceHigh)}`
    : money(stay.priceHigh);
  const beds = stay.beds === null ? "beds unconfirmed" : `${stay.beds} beds`;
  const amenities =
    stay.amenities === null
      ? "amenities unconfirmed"
      : stay.amenities.length > 0
        ? stay.amenities.join(", ")
        : "no amenities listed";
  return `${stay.name}: ${price}, ${beds}, ${amenities}`;
}

function StayRow({
  stay,
  groupId,
  onState,
}: {
  stay: PublicStay;
  groupId: string;
  onState: (state: PublicState) => void;
}) {
  const [mode, setMode] = useState<"none" | "edit" | "listing">("none");
  const { error, setError, run } = useRunner(onState);
  const close = () => {
    setMode("none");
    setError("");
  };
  const form = {
    kind: stay.estimate ? "estimate" : "listing",
    name: stay.name,
    priceLow: stay.priceLow === null ? "" : String(stay.priceLow),
    priceHigh: stay.estimate ? String(stay.priceHigh) : "",
    totalPrice: stay.estimate ? "" : String(stay.priceHigh),
    link: stay.link ?? "",
    beds: stay.beds === null ? "" : String(stay.beds),
    amenities: (stay.amenities ?? []).join(", "),
  };
  return (
    <li className="space-y-2 rounded-md border border-slate-300 p-2">
      <p className="flex flex-wrap items-center gap-2">
        <span>{stayText(stay)}</span>
        {stay.estimate && (
          <span className="rounded bg-amber-100 px-2 py-0.5 text-sm font-medium text-amber-900">
            Estimate
          </span>
        )}
        <ListingLink href={stay.link} />
      </p>
      <p className="flex flex-wrap gap-2">
        {stay.estimate && (
          <button
            type="button"
            aria-label={`Add listing to ${stay.name}`}
            className={small}
            onClick={() => setMode("listing")}
          >
            Add listing
          </button>
        )}
        {stay.canEdit && (
          <>
            <button
              type="button"
              aria-label={`Edit stay ${stay.name}`}
              className={small}
              onClick={() => setMode("edit")}
            >
              Edit
            </button>
            <button
              type="button"
              aria-label={`Remove stay ${stay.name}`}
              className={small}
              onClick={async () => {
                await run(removeStayAction(groupId, stay.id));
              }}
            >
              Remove
            </button>
          </>
        )}
      </p>
      {mode === "edit" && (
        <StayForm
          initial={form}
          submitLabel="Save stay"
          error={error}
          onCancel={close}
          onSubmit={async (raw) => {
            const ok = await run(editStayAction(groupId, stay.id, raw));
            if (ok) setMode("none");
            return ok;
          }}
        />
      )}
      {mode === "listing" && (
        <StayForm
          initial={{ ...form, kind: "listing", totalPrice: "", link: "" }}
          listingOnly
          submitLabel="Save listing"
          error={error}
          onCancel={close}
          onSubmit={async (raw) => {
            const ok = await run(addListingAction(groupId, stay.id, raw));
            if (ok) setMode("none");
            return ok;
          }}
        />
      )}
      {mode === "none" && <Alert text={error} />}
    </li>
  );
}

// ---- Costs ---------------------------------------------------------------

const emptyCost = {
  name: "",
  category: "food",
  amount: "",
  perPerson: false,
  optional: false,
};

function describeCost(item: PublicCost): string {
  const who = item.perPerson ? "each person pays" : "split across the group";
  const extra = item.optional ? ", optional" : "";
  return `${item.name} (${item.category}): $${item.amount}, ${who}${extra}`;
}

function CostSection({
  option,
  groupId,
  onState,
}: {
  option: PublicOption;
  groupId: string;
  onState: (state: PublicState) => void;
}) {
  const [cost, setCost] = useState(emptyCost);
  const [editing, setEditing] = useState<number | undefined>();
  const { error, setError, run } = useRunner(onState);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(
      editing === undefined
        ? addCostItemAction(groupId, option.id, cost)
        : editCostItemAction(groupId, editing, cost),
    );
    if (ok) {
      setCost(emptyCost);
      setEditing(undefined);
    }
  }

  return (
    <section className="space-y-3">
      <h4 className="font-semibold">Trip costs</h4>
      <p className="text-sm text-slate-700">
        Type in extras such as food and activities. A shared amount is the total
        for the group. A per-person amount is what each person pays.
      </p>
      <ul aria-label="Trip cost list" className="space-y-2">
        {option.costs.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center gap-2 rounded-md border border-slate-300 p-2"
          >
            <span>{describeCost(item)}</span>
            {item.canEdit && (
              <>
                <button
                  type="button"
                  aria-label={`Edit ${item.name}`}
                  className={small}
                  onClick={() => {
                    setEditing(item.id);
                    setError("");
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
                  className={small}
                  onClick={async () => {
                    if (await run(removeCostItemAction(groupId, item.id))) {
                      if (editing === item.id) {
                        setCost(emptyCost);
                        setEditing(undefined);
                      }
                    }
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={submit} noValidate className="space-y-4">
        <Field label="Cost item">
          <input
            type="text"
            value={cost.name}
            onChange={(e) => setCost({ ...cost, name: e.target.value })}
            className={inputClass}
          />
        </Field>
        <Field label="Category">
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
        </Field>
        <Field label="Amount">
          <input
            type="text"
            inputMode="decimal"
            value={cost.amount}
            onChange={(e) => setCost({ ...cost, amount: e.target.value })}
            className={inputClass}
          />
        </Field>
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
              onChange={(e) => setCost({ ...cost, optional: e.target.checked })}
              className={`size-5 accent-teal-700 ${focus}`}
            />
            Optional
          </label>
        </p>
        <Alert text={error} />
        <p className="flex flex-wrap gap-2">
          <button type="submit" className={`${buttonClass} ${primaryClass}`}>
            {editing === undefined ? "Add cost" : "Save cost"}
          </button>
          {editing !== undefined && (
            <button
              type="button"
              className={small}
              onClick={() => {
                setEditing(undefined);
                setCost(emptyCost);
                setError("");
              }}
            >
              Cancel edit
            </button>
          )}
        </p>
      </form>
    </section>
  );
}

// ---- Travel --------------------------------------------------------------

const emptyTravel = { city: "", mode: "drive", low: "", high: "" };

function TravelSection({
  option,
  groupId,
  onState,
}: {
  option: PublicOption;
  groupId: string;
  onState: (state: PublicState) => void;
}) {
  const [travel, setTravel] = useState(emptyTravel);
  const [editing, setEditing] = useState<number | undefined>();
  const { error, setError, run } = useRunner(onState);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ok = await run(
      editing === undefined
        ? addTravelAction(groupId, option.id, travel)
        : editTravelAction(groupId, editing, travel),
    );
    if (ok) {
      setTravel(emptyTravel);
      setEditing(undefined);
    }
  }

  const describe = (t: PublicTravel) =>
    `${t.city}: ${t.mode === "drive" ? "driving" : "flying"}, ${money(t.low)} to ${money(t.high)} each`;

  return (
    <section className="space-y-3">
      <h4 className="font-semibold">Travel estimates</h4>
      <p className="text-sm text-slate-700">
        One estimate per starting city, for each person. Budgets are checked
        against the higher price.
      </p>
      <p data-testid="travel-note" className="text-sm font-medium">
        {option.travelNote}
      </p>
      <ul aria-label="Travel estimate list" className="space-y-2">
        {option.travel.map((t) => (
          <li
            key={t.id}
            className="flex flex-wrap items-center gap-2 rounded-md border border-slate-300 p-2"
          >
            <span>{describe(t)}</span>
            <span className="rounded bg-amber-100 px-2 py-0.5 text-sm font-medium text-amber-900">
              Estimate
            </span>
            {t.canEdit && (
              <>
                <button
                  type="button"
                  aria-label={`Edit travel from ${t.city}`}
                  className={small}
                  onClick={() => {
                    setEditing(t.id);
                    setError("");
                    setTravel({
                      city: t.city,
                      mode: t.mode,
                      low: String(t.low),
                      high: String(t.high),
                    });
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  aria-label={`Remove travel from ${t.city}`}
                  className={small}
                  onClick={async () => {
                    if (await run(removeTravelAction(groupId, t.id))) {
                      if (editing === t.id) {
                        setTravel(emptyTravel);
                        setEditing(undefined);
                      }
                    }
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={submit} noValidate className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <Field label="Travel from city">
            <input
              type="text"
              value={travel.city}
              onChange={(e) => setTravel({ ...travel, city: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Travel mode">
            <select
              value={travel.mode}
              onChange={(e) => setTravel({ ...travel, mode: e.target.value })}
              className={inputClass}
            >
              <option value="drive">Driving</option>
              <option value="fly">Flying</option>
            </select>
          </Field>
          <Field label="Fare, low end">
            <input
              type="text"
              inputMode="decimal"
              value={travel.low}
              onChange={(e) => setTravel({ ...travel, low: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Fare, high end">
            <input
              type="text"
              inputMode="decimal"
              value={travel.high}
              onChange={(e) => setTravel({ ...travel, high: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>
        <Alert text={error} />
        <p className="flex flex-wrap gap-2">
          <button type="submit" className={`${buttonClass} ${primaryClass}`}>
            {editing === undefined
              ? "Add travel estimate"
              : "Save travel estimate"}
          </button>
          {editing !== undefined && (
            <button
              type="button"
              className={small}
              onClick={() => {
                setEditing(undefined);
                setTravel(emptyTravel);
                setError("");
              }}
            >
              Cancel edit
            </button>
          )}
        </p>
      </form>
    </section>
  );
}

// ---- Plans ---------------------------------------------------------------

function planPrice(plan: Plan): string {
  return plan.estimate
    ? `Estimate: ${money(plan.pricePerPersonLow ?? plan.pricePerPerson)} to ${money(plan.pricePerPerson)} each`
    : `${money(plan.pricePerPerson)} each`;
}

function Plans({ option }: { option: PublicOption }) {
  const { plans, blockers } = option;
  return (
    <section className="space-y-3">
      <h4 className="font-semibold">Plans</h4>
      {blockers.length > 0 && (
        <section aria-label={`No plan for ${option.destination}`}>
          <pre className="rounded-md border border-slate-300 bg-slate-50 p-3 text-sm whitespace-pre-wrap">
            {blockers.join("\n")}
          </pre>
        </section>
      )}
      <ol aria-label={`Plans for ${option.destination}`} className="space-y-3">
        {plans.map((plan) => (
          <li
            key={`${plan.stay}-${plan.weekend}`}
            className="rounded-md border border-slate-300 p-3"
          >
            <strong>{plan.stay}</strong>
            {plan.weekend === "" ? "" : `, ${plan.weekend}`}, {planPrice(plan)}{" "}
            <ListingLink href={plan.link ?? null} />
            {plan.unconfirmed && plan.unconfirmed.length > 0 && (
              <span className="block text-sm text-slate-700">
                Unconfirmed: {plan.unconfirmed.join(", ")}
              </span>
            )}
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
  );
}

// ---- One option ----------------------------------------------------------

function dates(option: PublicOption): string {
  return option.startDate === null || option.endDate === null
    ? "dates not set"
    : `${option.startDate} to ${option.endDate}`;
}

function OptionCard({
  option,
  groupId,
  votingOpen,
  onState,
}: {
  option: PublicOption;
  groupId: string;
  // Once voting closes, options cannot be deleted.
  votingOpen: boolean;
  onState: (state: PublicState) => void;
}) {
  const [mode, setMode] = useState<"none" | "edit" | "confirm">("none");
  const [stayForm, setStayForm] = useState(false);
  const { error, setError, run } = useRunner(onState);
  const stayRunner = useRunner(onState);

  return (
    <section
      aria-label={`Option ${option.destination}`}
      className="space-y-4 rounded-md border-2 border-slate-300 p-4"
    >
      <header className="space-y-1">
        <h3 className="text-lg font-semibold">{option.destination}</h3>
        <p>
          {dates(option)}
          {option.styles.length > 0 && ` · ${option.styles.join(", ")}`}
        </p>
        <p className="text-sm text-slate-700">
          {option.aiGenerated && (
            <span className="mr-2 rounded bg-violet-100 px-1.5 py-0.5 font-semibold text-violet-900">
              AI
            </span>
          )}
          Suggested by {option.suggestedBy}
        </p>
        {option.aiGenerated && (
          <>
            {option.pitch && <p>{option.pitch}</p>}
            <p className="text-sm font-medium text-slate-700">
              Estimates, not live prices. An AI guessed them, so check them
              before you book.
            </p>
          </>
        )}
        {option.canEdit && mode === "none" && (
          <p className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-label={`Edit option ${option.destination}`}
              className={small}
              onClick={() => setMode("edit")}
            >
              Edit option
            </button>
            {votingOpen && (
              <button
                type="button"
                aria-label={`Delete option ${option.destination}`}
                className={small}
                onClick={() => setMode("confirm")}
              >
                Delete option
              </button>
            )}
          </p>
        )}
        {mode === "confirm" && votingOpen && (
          <fieldset aria-label="Confirm delete" className="space-y-2">
            <p className="font-medium">
              Delete {option.destination} and all its stays, costs and travel
              estimates?
            </p>
            <p className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-label={`Confirm delete ${option.destination}`}
                className={`${buttonClass} bg-red-700 text-white hover:bg-red-800`}
                onClick={async () => {
                  await run(removeOptionAction(groupId, option.id));
                }}
              >
                Yes, delete it
              </button>
              <button
                type="button"
                className={small}
                onClick={() => setMode("none")}
              >
                Keep it
              </button>
            </p>
          </fieldset>
        )}
        {mode === "edit" && (
          <OptionForm
            initial={{
              destination: option.destination,
              startDate: option.startDate ?? "",
              endDate: option.endDate ?? "",
              styles: option.styles.join(", "),
            }}
            submitLabel="Save option"
            error={error}
            onCancel={() => {
              setMode("none");
              setError("");
            }}
            onSubmit={async (raw) => {
              const ok = await run(editOptionAction(groupId, option.id, raw));
              if (ok) setMode("none");
              return ok;
            }}
          />
        )}
        {mode !== "edit" && <Alert text={error} />}
      </header>

      <section className="space-y-3">
        <h4 className="font-semibold">Stays</h4>
        <ul
          aria-label={`Stays for ${option.destination}`}
          className="space-y-2"
        >
          {option.stays.map((stay) => (
            <StayRow
              key={stay.id}
              stay={stay}
              groupId={groupId}
              onState={onState}
            />
          ))}
        </ul>
        {stayForm ? (
          <StayForm
            initial={emptyStay}
            submitLabel="Add stay"
            error={stayRunner.error}
            onCancel={() => {
              setStayForm(false);
              stayRunner.setError("");
            }}
            onSubmit={async (raw) => {
              const ok = await stayRunner.run(
                addStayAction(groupId, option.id, raw),
              );
              if (ok) setStayForm(false);
              return ok;
            }}
          />
        ) : (
          <button
            type="button"
            className={small}
            onClick={() => setStayForm(true)}
          >
            Add a stay
          </button>
        )}
      </section>

      <TravelSection option={option} groupId={groupId} onState={onState} />
      <CostSection option={option} groupId={groupId} onState={onState} />
      <Plans option={option} />
    </section>
  );
}

// ---- AI suggestions ------------------------------------------------------

function AiSuggest({
  groupId,
  state,
  onState,
}: {
  groupId: string;
  state: PublicState;
  onState: (state: PublicState) => void;
}) {
  const [value, setValue] = useState({ startDate: "", endDate: "" });
  const [adult, setAdult] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { available, message, needsAgeConfirmation } = state.aiSuggestions;

  if (!available) {
    return (
      <section aria-label="AI suggestions" className="space-y-2">
        <h3 className="text-lg font-semibold">AI suggestions</h3>
        <p>{message}</p>
      </section>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNote("");
    const result = await suggestDestinationsAction(groupId, {
      ...value,
      confirmAdult: adult,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setNote(result.message);
    onState(result.state);
  }

  return (
    <section aria-label="AI suggestions" className="space-y-3">
      <h3 className="text-lg font-semibold">Not sure where to go?</h3>
      <p className="text-sm text-slate-700">
        An AI can suggest three destinations. It is told only your dates, the
        group's starting cities and general interests, never names, budgets or
        messages. Its prices are estimates, not live prices.
      </p>
      <form onSubmit={submit} noValidate className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <Field label="Suggestion start date">
            <input
              type="date"
              value={value.startDate}
              onChange={(e) =>
                setValue({ ...value, startDate: e.target.value })
              }
              className={inputClass}
            />
          </Field>
          <Field label="Suggestion end date">
            <input
              type="date"
              value={value.endDate}
              onChange={(e) => setValue({ ...value, endDate: e.target.value })}
              className={inputClass}
            />
          </Field>
        </div>
        {needsAgeConfirmation && (
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={adult}
              onChange={(e) => setAdult(e.target.checked)}
            />
            I'm 18 or older
          </label>
        )}
        <Alert text={error} />
        {note !== "" && <p role="status">{note}</p>}
        <button
          type="submit"
          disabled={busy}
          className={`${buttonClass} ${primaryClass}`}
        >
          {busy ? "Asking…" : "Suggest destinations"}
        </button>
      </form>
    </section>
  );
}

// ---- All options ---------------------------------------------------------

export function OptionsSection({
  groupId,
  state,
  onState,
}: {
  groupId: string;
  state: PublicState;
  onState: (state: PublicState) => void;
}) {
  const { error, run } = useRunner(onState);
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">
        Destination options ({state.options.length})
      </h2>
      <p className="text-sm text-slate-700">
        Compare several trips. Prices marked Estimate are ranges, and budgets
        are checked against the higher price. Links are shown but never opened
        by this site.
      </p>
      {state.options.map((option) => (
        <OptionCard
          key={option.id}
          option={option}
          groupId={groupId}
          votingOpen={state.voting.open}
          onState={onState}
        />
      ))}
      {state.voting.open ? (
        <>
          <section aria-label="Suggest a destination" className="space-y-3">
            <h3 className="text-lg font-semibold">Suggest a destination</h3>
            <OptionForm
              initial={emptyOption}
              submitLabel="Add option"
              error={error}
              onSubmit={(raw) => run(addOptionAction(groupId, raw))}
            />
          </section>
          <AiSuggest groupId={groupId} state={state} onState={onState} />
        </>
      ) : (
        <p>
          Voting is closed, so options cannot be added or deleted. Stays, costs
          and travel estimates can still be edited.
        </p>
      )}
    </section>
  );
}
