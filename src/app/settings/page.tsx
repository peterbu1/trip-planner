import Link from "next/link";
import { getDb } from "../../server/db.ts";
import { listGroups } from "../../server/groups.ts";
import { requireUser } from "../../server/session.ts";
import { DeleteAccount } from "./delete-account.tsx";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser("/settings");
  const groups = await listGroups(await getDb(), user.id);
  // Deleting the account deletes the groups this user organizes.
  const organized = groups.filter((g) => g.isOrganizer).map((g) => g.name);
  return (
    <main className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-slate-600">Signed in as {user.email}.</p>
      </div>
      <DeleteAccount organized={organized} />
      <p className="text-sm">
        <Link href="/privacy" className="underline">
          Privacy notice
        </Link>
      </p>
    </main>
  );
}
