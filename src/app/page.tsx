import { loadState } from "../server/actions.ts";
import { Planner } from "./planner.tsx";

// The group lives in the database, so this page is built on every request.
export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await loadState();
  return (
    <main className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Trip Planner</h1>
        <p className="mt-1 text-slate-600">
          Group trips that everyone can live with.
        </p>
      </div>
      <Planner initial={initial} />
    </main>
  );
}
