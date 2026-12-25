import type { PublicState } from "./public-state.ts";

// The parts of the state that other members change while the page is open:
// which options there are, their votes, and messages. An option the page
// already has keeps everything else as it was, so a refresh cannot disturb a
// form someone is filling in. Returns the same object when nothing changed, so
// the page does not draw again.
export function mergeLive(prev: PublicState, next: PublicState): PublicState {
  const have = new Map(prev.options.map((o) => [o.id, o]));
  let changed =
    JSON.stringify(prev.voting) !== JSON.stringify(next.voting) ||
    JSON.stringify(prev.messages) !== JSON.stringify(next.messages) ||
    prev.options.length !== next.options.length;
  // The new list decides which options there are: a new one appears, and a
  // deleted one goes.
  const options = next.options.map((fresh) => {
    const option = have.get(fresh.id);
    if (!option) {
      changed = true;
      return fresh;
    }
    if (
      fresh.votes === option.votes &&
      fresh.workable === option.workable &&
      fresh.isWinner === option.isWinner
    ) {
      return option;
    }
    changed = true;
    return {
      ...option,
      votes: fresh.votes,
      workable: fresh.workable,
      isWinner: fresh.isWinner,
    };
  });
  if (!changed) return prev;
  return {
    ...prev,
    options,
    voting: next.voting,
    messages: next.messages,
  };
}
