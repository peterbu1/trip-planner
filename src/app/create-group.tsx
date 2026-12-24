"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { createGroupAction } from "../server/actions.ts";
import { buttonClass, inputClass, primaryClass } from "./ui.ts";

export function CreateGroup({ needsName }: { needsName: boolean }) {
  const router = useRouter();
  const [error, setError] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const result = await createGroupAction(
      String(data.get("name") ?? ""),
      String(data.get("displayName") ?? ""),
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/groups/${result.groupId}`);
  }

  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Create a group</h2>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <label className="flex flex-col gap-1 font-medium">
          Group name
          <input name="name" type="text" className={inputClass} />
        </label>
        {needsName && (
          <label className="flex flex-col gap-1 font-medium">
            Your display name
            <input name="displayName" type="text" className={inputClass} />
          </label>
        )}
        {error && (
          <p role="alert" className="font-medium text-red-700">
            {error}
          </p>
        )}
        <button type="submit" className={`${buttonClass} ${primaryClass}`}>
          Create group
        </button>
      </form>
    </section>
  );
}
