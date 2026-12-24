import { loadState } from "../server/actions.ts";
import { Planner } from "./planner.tsx";

// The group lives in the database, so this page is built on every request.
export const dynamic = "force-dynamic";

export default async function Page() {
  const initial = await loadState();
  return (
    <main>
      <h1>Trip Planner</h1>
      <p>Group trips that everyone can live with.</p>
      <Planner initial={initial} />
    </main>
  );
}
