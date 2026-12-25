import type { PublicState } from "./public-state.ts";

// The parts of the state that other members change while the page is open:
// votes and messages. Everything else is left as the page has it, so a refresh
// cannot disturb a form someone is filling in. Returns the same object when
// nothing changed, so the page does not draw again.
export function mergeLive(prev: PublicState, next: PublicState): PublicState {
  const live = new Map(next.options.map((o) => [o.id, o]));
  let changed =
    JSON.stringify(prev.voting) !== JSON.stringify(next.voting) ||
    JSON.stringify(prev.messages) !== JSON.stringify(next.messages);
  const options = prev.options.map((option) => {
    const fresh = live.get(option.id);
    if (
      !fresh ||
      (fresh.votes === option.votes &&
        fresh.workable === option.workable &&
        fresh.isWinner === option.isWinner)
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
