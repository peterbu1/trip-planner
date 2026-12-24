"use client";

import { type FormEvent, useState } from "react";
import { parseFriendInput, stayOptions } from "../friend-input.ts";
import { friends as sampleFriends, stays } from "../sample.ts";
import { bestPlans, describeBlockers, explainNoPlan } from "../solver.ts";
import type { Friend } from "../types.ts";

const options = stayOptions(stays);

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

export function Planner() {
  const [group, setGroup] = useState<Friend[]>([]);
  const [error, setError] = useState("");

  const plans = bestPlans(stays, group);
  const blockers =
    plans.length === 0 ? describeBlockers(explainNoPlan(stays, group)) : [];

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const strings = (key: string) =>
      data.getAll(key).filter((v): v is string => typeof v === "string");
    const result = parseFriendInput(
      {
        name: String(data.get("name") ?? ""),
        budget: String(data.get("budget") ?? ""),
        weekends: strings("weekends"),
        mustHaves: strings("mustHaves"),
        niceToHaves: strings("niceToHaves"),
      },
      options,
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setGroup((current) => [...current, result.friend]);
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
            onClick={() => {
              setGroup(sampleFriends);
              setError("");
            }}
          >
            Load sample group
          </button>{" "}
          <button
            type="button"
            onClick={() => {
              setGroup([]);
              setError("");
            }}
          >
            Clear group
          </button>
        </p>
      </section>

      <section>
        <h2>Group ({group.length})</h2>
        <ul aria-label="Friends">
          {group.map((friend, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat
            <li key={`${friend.name}-${i}`}>{friend.name}</li>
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
