import type { TripCosts } from "./cost.ts";
import { breaksLimits, type LimitKind } from "./solver.ts";
import type { Friend, Stay } from "./types.ts";

// groupSize is needed because price per person depends on it.
export interface Proposal {
  stay: Stay;
  groupSize: number;
  round: number;
  // Trip extras and opt-in counts. Omitted means the stay is the whole cost.
  costs?: TripCosts;
}

// Never holds a budget. `blockers` is for the mediator only and must not be
// shown to the group next to a name. `missing` holds amenity names only.
export type AgentResponse =
  | { accept: true }
  | { accept: false; blockers: LimitKind[]; missing: string[] };

// Scripted and model-backed agents both implement this. Inputs and outputs
// are plain data. A model may shape a response, but hard limits are code.
export interface FriendAgent {
  readonly name: string;
  respond(proposal: Proposal): Promise<AgentResponse>;
}

// Follows fixed rules: never breaks a hard limit, and tolerates one more
// missing nice-to-have each round.
export class ScriptedAgent implements FriendAgent {
  readonly name: string;
  readonly #friend: Friend;

  constructor(friend: Friend) {
    this.name = friend.name;
    this.#friend = structuredClone(friend);
  }

  async respond(proposal: Proposal): Promise<AgentResponse> {
    const { stay, groupSize } = proposal;
    const blockers = breaksLimits(
      stay,
      this.#friend,
      groupSize,
      proposal.costs,
    );
    if (blockers.length > 0) return { accept: false, blockers, missing: [] };

    const round = Number.isFinite(proposal.round)
      ? Math.max(0, Math.floor(proposal.round))
      : 0;
    const missing = this.#friend.niceToHaves.filter(
      (item) => !stay.amenities.includes(item),
    );
    if (missing.length <= round) return { accept: true };
    return { accept: false, blockers: [], missing };
  }
}
