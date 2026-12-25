"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { joinGroupAction } from "../../../server/actions.ts";
import { buttonClass, inputClass, primaryClass } from "../../ui.ts";

export function JoinForm({
  token,
  needsName,
}: {
  token: string;
  needsName: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const result = await joinGroupAction(
      token,
      String(data.get("displayName") ?? ""),
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.push(`/groups/${result.groupId}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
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
        Join group
      </button>
    </form>
  );
}
