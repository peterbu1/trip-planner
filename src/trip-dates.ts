import type { PublicOption, PublicVoting } from "./public-state.ts";

export const datesNotSet = "Dates not set";

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// "2027-06-20" becomes "20 Jun 2027". Done by hand so the server and the
// browser always print the same text.
export function formatDay(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const month = months[Number(match[2]) - 1];
  if (!month) return iso;
  return `${Number(match[3])} ${month} ${match[1]}`;
}

function range(start: string, end: string): string {
  return start === end
    ? formatDay(start)
    : `${formatDay(start)} to ${formatDay(end)}`;
}

// The trip has no date of its own. Once voting has a winner, show that
// option's dates. Before that, show the span of all options that have dates.
export function tripDateLabel(
  options: PublicOption[],
  voting: Pick<PublicVoting, "winnerOptionId">,
): string {
  const winner = options.find((o) => o.id === voting.winnerOptionId);
  if (winner?.startDate && winner.endDate) {
    return range(winner.startDate, winner.endDate);
  }
  let start: string | null = null;
  let end: string | null = null;
  for (const option of options) {
    if (!option.startDate || !option.endDate) continue;
    if (start === null || option.startDate < start) start = option.startDate;
    if (end === null || option.endDate > end) end = option.endDate;
  }
  return start && end ? range(start, end) : datesNotSet;
}
