import type { Compromise } from "./solver.ts";

// A found plan, from the mediator or the solver. Group-visible data only.
export interface Found {
  stay: string;
  pricePerPerson: number;
  compromises: Compromise[];
}

export interface GroupResult {
  groupSize: number;
  negotiated?: Found;
  solver?: Found;
}

// Missing nice-to-haves per friend. Compromises only list friends who miss
// something, so the rest of the group counts as 0.
export function missingCounts(found: Found, groupSize: number): number[] {
  const listed = found.compromises.map((c) => c.missing.length);
  const zeros = Math.max(0, groupSize - listed.length);
  return [...listed, ...new Array<number>(zeros).fill(0)];
}

export interface Evenness {
  max: number;
  stdDev: number;
}

export function evenness(counts: readonly number[]): Evenness {
  if (counts.length === 0) return { max: 0, stdDev: 0 };
  const avg = counts.reduce((s, n) => s + n, 0) / counts.length;
  const variance =
    counts.reduce((s, n) => s + (n - avg) ** 2, 0) / counts.length;
  return { max: Math.max(...counts), stdDev: Math.sqrt(variance) };
}

const mean = (values: readonly number[]) =>
  values.length === 0 ? 0 : values.reduce((s, n) => s + n, 0) / values.length;

export interface EvennessSummary {
  meanMax: number;
  worstMax: number;
  meanStdDev: number;
}

interface Sized {
  found: Found;
  groupSize: number;
}

export function summarizeEvenness(items: readonly Sized[]): EvennessSummary {
  const all = items.map((i) => evenness(missingCounts(i.found, i.groupSize)));
  return {
    meanMax: mean(all.map((e) => e.max)),
    worstMax: Math.max(0, ...all.map((e) => e.max)),
    meanStdDev: mean(all.map((e) => e.stdDev)),
  };
}

export interface Summary {
  groups: number;
  negotiatedFound: number;
  solverFound: number;
  both: number;
  onlyNegotiated: number;
  onlySolver: number;
  neither: number;
  sameStay: number;
  negotiatedEvenness: EvennessSummary;
  solverEvenness: EvennessSummary;
  // Negotiated minus solver, over groups where both found a plan.
  meanPriceGap: number;
  meanWorstGap: number;
}

const worst = (f: Found) =>
  Math.max(0, ...f.compromises.map((c) => c.missing.length));

export function summarize(results: readonly GroupResult[]): Summary {
  const pairs = results.flatMap((r) =>
    r.negotiated && r.solver ? [{ n: r.negotiated, s: r.solver }] : [],
  );
  const sized = (pick: (r: GroupResult) => Found | undefined): Sized[] =>
    results.flatMap((r) => {
      const found = pick(r);
      return found ? [{ found, groupSize: r.groupSize }] : [];
    });
  const negotiated = sized((r) => r.negotiated);
  const solver = sized((r) => r.solver);
  return {
    groups: results.length,
    negotiatedFound: negotiated.length,
    solverFound: solver.length,
    both: pairs.length,
    onlyNegotiated: results.filter((r) => r.negotiated && !r.solver).length,
    onlySolver: results.filter((r) => !r.negotiated && r.solver).length,
    neither: results.filter((r) => !r.negotiated && !r.solver).length,
    sameStay: pairs.filter((p) => p.n.stay === p.s.stay).length,
    negotiatedEvenness: summarizeEvenness(negotiated),
    solverEvenness: summarizeEvenness(solver),
    meanPriceGap: mean(
      pairs.map((p) => p.n.pricePerPerson - p.s.pricePerPerson),
    ),
    meanWorstGap: mean(pairs.map((p) => worst(p.n) - worst(p.s))),
  };
}

// Whole-number tokens only, so "150" is not found inside "1500" or "150.5".
// Numbers in `allowed` (prices, beds, counts) are skipped: they may appear
// legitimately and would otherwise look like a leak.
export function findLeakedBudgets(
  text: string,
  budgets: readonly number[],
  allowed: ReadonlySet<number> = new Set(),
): number[] {
  const tokens = new Set(
    (text.match(/\d+(?:\.\d+)?/g) ?? [])
      .filter((t) => !t.includes("."))
      .map(Number),
  );
  return [...new Set(budgets)].filter((b) => tokens.has(b) && !allowed.has(b));
}

const pct = (n: number, total: number) =>
  total === 0 ? "0%" : `${Math.round((n / total) * 100)}%`;
const fixed = (n: number) => (Object.is(n, -0) ? 0 : n).toFixed(2);

// Aggregates only. Never prints a budget or ties a name to a limit.
export function formatReport(
  s: Summary,
  seed: number,
  leakedBudgets: number,
): string {
  const ev = (e: EvennessSummary) =>
    `avg worst ${fixed(e.meanMax)}, worst ${e.worstMax}, avg spread ${fixed(e.meanStdDev)}`;
  return [
    `Simulated ${s.groups} groups (seed ${seed})`,
    "",
    "Plans found",
    `  Negotiation: ${s.negotiatedFound} of ${s.groups} (${pct(s.negotiatedFound, s.groups)})`,
    `  Solver:      ${s.solverFound} of ${s.groups} (${pct(s.solverFound, s.groups)})`,
    "",
    "Shared compromises (missing nice-to-haves per friend)",
    `  Negotiation: ${ev(s.negotiatedEvenness)}`,
    `  Solver:      ${ev(s.solverEvenness)}`,
    "",
    "Negotiation vs solver's best plan",
    `  Both found a plan: ${s.both}, same stay in ${s.sameStay} (${pct(s.sameStay, s.both)})`,
    `  Only negotiation found one: ${s.onlyNegotiated}`,
    `  Only solver found one: ${s.onlySolver}`,
    `  Neither: ${s.neither}`,
    `  Avg price gap per person (negotiation - solver): ${fixed(s.meanPriceGap)}`,
    `  Avg worst-compromise gap (negotiation - solver): ${fixed(s.meanWorstGap)}`,
    "  The solver ranks fairness first; the mediator takes the cheapest stay all accept,",
    "  so expect negotiation to be cheaper but less even.",
    "",
    leakedBudgets === 0
      ? "Budgets in output: none"
      : `Budgets in output: ${leakedBudgets} FOUND`,
  ].join("\n");
}
