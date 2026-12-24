import { requireUser } from "../../server/session.ts";
import { DeleteAccount } from "./delete-account.tsx";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <main className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-slate-600">Signed in as {user.email}.</p>
      </div>
      <DeleteAccount />
    </main>
  );
}
