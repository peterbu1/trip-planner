"use client";

import { type FormEvent, useState } from "react";
import { fixedInterests, type MyDetails } from "../friend-input.ts";
import type { PublicState } from "../public-state.ts";
import { saveMyDetailsAction } from "../server/actions.ts";
import type { DateRange } from "../types.ts";
import { buttonClass, focus, inputClass, primaryClass } from "./ui.ts";

const chip =
  "flex min-h-11 items-center gap-2 rounded-md border border-slate-300 px-3 has-[:checked]:border-teal-700 has-[:checked]:bg-teal-50";

function toggle<T>(list: T[], value: T, on: boolean): T[] {
  return on
    ? [...list.filter((v) => v !== value), value]
    : list.filter((v) => v !== value);
}

function Choices({
  legend,
  prefix,
  values,
  chosen,
  onChange,
}: {
  legend: string;
  prefix: string;
  values: string[];
  chosen: string[];
  onChange: (next: string[]) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {values.map((value) => (
          <label key={value} className={chip}>
            <input
              type="checkbox"
              checked={chosen.includes(value)}
              onChange={(e) =>
                onChange(toggle(chosen, value, e.target.checked))
              }
              aria-label={`${prefix}: ${value}`}
              className={`size-5 accent-teal-700 ${focus}`}
            />{" "}
            {value}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function splitList(text: string): string[] {
  return text
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t !== "");
}

// The member's own details. Nothing here is sent to anyone else: it is saved
// for the signed-in member alone, and the page shows others only whether it is
// filled in.
export function DetailsForm({
  groupId,
  state,
  mine,
  defaultCity,
  optionalItems,
  onSaved,
}: {
  groupId: string;
  state: PublicState;
  mine: MyDetails | undefined;
  defaultCity: string;
  optionalItems: { id: number; name: string; option: string }[];
  onSaved: (state: PublicState) => void;
}) {
  const known = (list: string[]) =>
    list.filter((i) => !fixedInterests.includes(i));
  const [budget, setBudget] = useState(mine?.budget ?? "");
  const [ranges, setRanges] = useState<DateRange[]>(
    mine && mine.dateRanges.length > 0
      ? mine.dateRanges
      : [{ start: "", end: "" }],
  );
  const [mustHaves, setMustHaves] = useState(mine?.mustHaves ?? []);
  const [niceToHaves, setNiceToHaves] = useState(mine?.niceToHaves ?? []);
  const [optIns, setOptIns] = useState((mine?.optIns ?? []).map(String));
  const [interests, setInterests] = useState(
    (mine?.interests ?? []).filter((i) => fixedInterests.includes(i)),
  );
  const [otherInterests, setOtherInterests] = useState(
    known(mine?.interests ?? []).join(", "),
  );
  const [ruledOut, setRuledOut] = useState(
    (mine?.ruledOutPlaces ?? []).join(", "),
  );
  const [city, setCity] = useState(mine?.startingCity ?? "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  function setRange(index: number, change: Partial<DateRange>) {
    setSaved(false);
    setRanges(ranges.map((r, i) => (i === index ? { ...r, ...change } : r)));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const result = await saveMyDetailsAction(groupId, {
      budget,
      dateRanges: ranges.filter((r) => r.start !== "" || r.end !== ""),
      mustHaves,
      niceToHaves,
      optIns: optIns.map(Number),
      interests: [...interests, ...splitList(otherInterests)],
      ruledOutPlaces: splitList(ruledOut),
      startingCity: city,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setSaved(true);
    onSaved(result.state);
  }

  const changed =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      setSaved(false);
      set(v);
    };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <p>
        <label className="flex flex-col gap-1 font-medium">
          Max budget{" "}
          <input
            name="budget"
            type="text"
            inputMode="decimal"
            value={budget}
            onChange={(e) => changed(setBudget)(e.target.value)}
            className={inputClass}
          />
        </label>
      </p>
      <fieldset className="space-y-2">
        <legend className="font-medium">Dates I am free</legend>
        {state.options.length > 0 && (
          <p className="text-sm text-slate-700">
            Options are on:{" "}
            {state.options
              .map((o) =>
                o.startDate === null || o.endDate === null
                  ? `${o.destination} (dates not set)`
                  : `${o.destination} (${o.startDate} to ${o.endDate})`,
              )
              .join(", ")}
            . An option works for you only if one range covers all of its dates.
          </p>
        )}
        {ranges.map((range, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: ranges have no id
          <div key={i} className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 font-medium">
              Range {i + 1} start
              <input
                type="date"
                value={range.start}
                onChange={(e) => setRange(i, { start: e.target.value })}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              Range {i + 1} end
              <input
                type="date"
                value={range.end}
                onChange={(e) => setRange(i, { end: e.target.value })}
                className={inputClass}
              />
            </label>
            <button
              type="button"
              aria-label={`Remove range ${i + 1}`}
              className={`${buttonClass} border border-slate-400 bg-white hover:bg-slate-100`}
              onClick={() => {
                setSaved(false);
                setRanges(ranges.filter((_, j) => j !== i));
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className={`${buttonClass} border border-slate-400 bg-white hover:bg-slate-100`}
          onClick={() => {
            setSaved(false);
            setRanges([...ranges, { start: "", end: "" }]);
          }}
        >
          Add date range
        </button>
      </fieldset>
      <Choices
        legend="Must-haves"
        prefix="Must-have"
        values={state.amenities}
        chosen={mustHaves}
        onChange={changed(setMustHaves)}
      />
      <Choices
        legend="Nice-to-haves"
        prefix="Nice-to-have"
        values={state.amenities}
        chosen={niceToHaves}
        onChange={changed(setNiceToHaves)}
      />
      <Choices
        legend="Interests"
        prefix="Interest"
        values={fixedInterests}
        chosen={interests}
        onChange={changed(setInterests)}
      />
      <p>
        <label className="flex flex-col gap-1 font-medium">
          Other interests (separate with commas, up to 3)
          <input
            type="text"
            value={otherInterests}
            onChange={(e) => changed(setOtherInterests)(e.target.value)}
            className={inputClass}
          />
        </label>
      </p>
      <p>
        <label className="flex flex-col gap-1 font-medium">
          Places I rule out (separate with commas)
          <input
            type="text"
            value={ruledOut}
            onChange={(e) => changed(setRuledOut)(e.target.value)}
            className={inputClass}
          />
        </label>
      </p>
      <p>
        <label className="flex flex-col gap-1 font-medium">
          My starting city
          <input
            type="text"
            value={city}
            placeholder={defaultCity}
            onChange={(e) => changed(setCity)(e.target.value)}
            className={inputClass}
          />
        </label>
      </p>
      <p className="text-sm text-slate-700">
        Interests, ruled-out places and your starting city are saved but do not
        change plans yet. Only you can see what you enter here.
      </p>
      {optionalItems.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-medium">
            Optional extras I will pay for
          </legend>
          <div className="flex flex-wrap gap-2">
            {optionalItems.map((item) => (
              <label key={item.id} className={chip}>
                <input
                  type="checkbox"
                  checked={optIns.includes(String(item.id))}
                  onChange={(e) =>
                    changed(setOptIns)(
                      toggle(optIns, String(item.id), e.target.checked),
                    )
                  }
                  aria-label={
                    state.options.length > 1
                      ? `Opt in: ${item.name} (${item.option})`
                      : `Opt in: ${item.name}`
                  }
                  className={`size-5 accent-teal-700 ${focus}`}
                />{" "}
                {item.name}
                {state.options.length > 1 && ` (${item.option})`}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="font-medium text-red-700">
          {error}
        </p>
      )}
      {saved && (
        <p data-testid="details-saved" className="font-medium text-teal-800">
          Details saved.
        </p>
      )}
      <button type="submit" className={`${buttonClass} ${primaryClass}`}>
        Save my details
      </button>
    </form>
  );
}
