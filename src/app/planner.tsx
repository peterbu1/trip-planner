"use client";

import { type FormEvent, useState } from "react";
import type { PublicState } from "../public-state.ts";
import {
  addFriendAction,
  clearGroupAction,
  loadSampleGroupAction,
} from "../server/actions.ts";

function Checkboxes({
  legend,
  prefix,
  name,
  values,
}: {
  legend: string;
  prefix: string;
  name: string;
  values: string[];
}) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      {values.map((value) => (
        <label key={value} style={{ marginRight: "1rem" }}>
          <input
            type="checkbox"
            name={name}
            value={value}
            aria-label={`${prefix}: ${value}`}
          />{" "}
          {value}
        </label>
      ))}
    </fieldset>
  );
}

export function Planner({ initial }: { initial: PublicState }) {
  const [state, setState] = useState(initial);
  const [error, setError] = useState("");
  const options = { weekends: state.weekends, amenities: state.amenities };
  const { friendNames, plans, blockers } = state;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const strings = (key: string) =>
      data.getAll(key).filter((v): v is string => typeof v === "string");
    const result = await addFriendAction({
      name: String(data.get("name") ?? ""),
      budget: String(data.get("budget") ?? ""),
      weekends: strings("weekends"),
      mustHaves: strings("mustHaves"),
      niceToHaves: strings("niceToHaves"),
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setState(result.state);
    form.reset();
  }

  return (
    <>
      <section>
        <h2>Add a friend</h2>
        <form onSubmit={onSubmit} noValidate>
          <p>
            <label>
              Name <input name="name" type="text" />
            </label>
          </p>
          <p>
            <label>
              Max budget <input name="budget" type="text" inputMode="decimal" />
            </label>
          </p>
          <Checkboxes
            legend="Available weekends"
            prefix="Weekend"
            name="weekends"
            values={options.weekends}
          />
          <Checkboxes
            legend="Must-haves"
            prefix="Must-have"
            name="mustHaves"
            values={options.amenities}
          />
          <Checkboxes
            legend="Nice-to-haves"
            prefix="Nice-to-have"
            name="niceToHaves"
            values={options.amenities}
          />
          {error && <p role="alert">{error}</p>}
          <button type="submit">Add friend</button>
        </form>
        <p>
          <button
            type="button"
            onClick={async () => {
              setState(await loadSampleGroupAction());
              setError("");
            }}
          >
            Load sample group
          </button>{" "}
          <button
            type="button"
            onClick={async () => {
              setState(await clearGroupAction());
              setError("");
            }}
          >
            Clear group
          </button>
        </p>
      </section>

      <section>
        <h2>Group ({friendNames.length})</h2>
        <ul aria-label="Friends">
          {friendNames.map((name, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat
            <li key={`${name}-${i}`}>{name}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Plans</h2>
        {blockers.length > 0 && (
          <section aria-label="No plan">
            <pre>{blockers.join("\n")}</pre>
          </section>
        )}
        <ol aria-label="Plans">
          {plans.map((plan) => (
            <li key={`${plan.stay}-${plan.weekend}`}>
              <strong>{plan.stay}</strong>, {plan.weekend}, $
              {plan.pricePerPerson} each
              <ul>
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
    </>
  );
}
