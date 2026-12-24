import type { FriendAgent } from "./agent.ts";
import { commonCost, noCosts, type TripCosts } from "./cost.ts";
import type { Compromise } from "./solver.ts";
import type { Stay } from "./types.ts";

export const defaultMaxRounds = 3;

// Holds names, amenity names, the stay and prices only. Never a limit kind.
export type Outcome =
  | {
      status: "agreed";
      stay: Stay;
      pricePerPerson: number;
      rounds: number;
      compromises: Compromise[];
    }
  | { status: "none"; rounds: number };

export interface NegotiateOptions {
  maxRounds?: number;
  // Trip extras, so agents judge the whole trip. Shown price is the common part.
  costs?: TripCosts;
}

// The mediator only sees what agents return. `verify` is the solver's check,
// supplied by the caller who holds the friend data. An agent saying yes is
// never enough on its own.
export async function negotiate(
  stays: readonly Stay[],
  agents: readonly FriendAgent[],
  verify: (stay: Stay) => boolean,
  options: NegotiateOptions = {},
): Promise<Outcome> {
  const requested = options.maxRounds ?? defaultMaxRounds;
  const maxRounds = Number.isFinite(requested)
    ? Math.max(0, Math.floor(requested))
    : defaultMaxRounds;
  if (agents.length === 0) return { status: "none", rounds: 0 };
  const costs = options.costs ?? noCosts;
  // Agents get costs only when the caller supplied them.
  const extra = options.costs ? { costs } : {};

  const candidates = [...stays].sort(
    (a, b) => a.totalPrice - b.totalPrice || a.name.localeCompare(b.name),
  );
  // Stays an agent hard-blocked or the solver refused: later rounds won't help.
  const dropped = new Set<Stay>();
  // Amenities each agent said it lacked, per stay. Used for compromises only.
  const lacked = new Map<Stay, Map<string, string[]>>();

  for (let round = 0; round < maxRounds; round++) {
    for (const stay of candidates) {
      if (dropped.has(stay)) continue;
      const responses = await Promise.all(
        agents.map((agent) =>
          agent.respond({ stay, groupSize: agents.length, round, ...extra }),
        ),
      );
      let allAccept = true;
      for (const [i, response] of responses.entries()) {
        if (response.accept) continue;
        allAccept = false;
        if (response.blockers.length > 0) {
          dropped.add(stay);
        } else {
          const perStay = lacked.get(stay) ?? new Map<string, string[]>();
          perStay.set(agents[i]?.name ?? "", response.missing);
          lacked.set(stay, perStay);
        }
      }
      if (!allAccept) continue;
      if (!verify(stay)) {
        dropped.add(stay);
        continue;
      }
      const compromises = [...(lacked.get(stay) ?? [])]
        .map(([name, missing]) => ({ name, missing }))
        .filter((c) => c.missing.length > 0);
      return {
        status: "agreed",
        stay,
        pricePerPerson: commonCost(stay, costs, agents.length),
        rounds: round + 1,
        compromises,
      };
    }
  }
  return { status: "none", rounds: maxRounds };
}

// `noAgreementNotes` is group-level text, such as describeBlockers output.
export function formatOutcome(
  outcome: Outcome,
  noAgreementNotes: readonly string[] = [],
): string {
  const plural = outcome.rounds === 1 ? "" : "s";
  if (outcome.status === "none") {
    return [
      `No agreement after ${outcome.rounds} round${plural}.`,
      ...noAgreementNotes,
    ].join("\n");
  }
  const { stay, pricePerPerson: price, compromises } = outcome;
  return [
    `Agreed on ${stay.name} (${stay.weekend}, $${price} each) in ${outcome.rounds} round${plural}.`,
    ...compromises.map(
      (c) => `  ${c.name} goes without: ${c.missing.join(", ")}`,
    ),
  ].join("\n");
}
