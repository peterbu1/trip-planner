"use client";

import { useState } from "react";
import { deleteAccountAction } from "../../server/actions.ts";
import { buttonClass, secondaryClass } from "../ui.ts";

export function DeleteAccount({ organized }: { organized: string[] }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Delete account</h2>
      <p>
        This deletes your account and the friends you added to other groups. It
        cannot be undone.
      </p>
      {organized.length > 0 && (
        <div role="alert" className="font-medium text-red-700">
          <p>
            You organize {organized.length === 1 ? "a group" : "groups"}.
            Deleting your account deletes{" "}
            {organized.length === 1 ? "it" : "them"} for every member, with the
            trip and every friend, stay and cost under it:
          </p>
          <ul
            aria-label="Groups that will be deleted"
            className="list-inside list-disc"
          >
            {organized.map((name, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: names may repeat
              <li key={`${name}-${i}`}>{name}</li>
            ))}
          </ul>
        </div>
      )}
      {confirming ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => deleteAccountAction()}
            className={`${buttonClass} bg-red-700 text-white hover:bg-red-800`}
          >
            Yes, delete everything
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className={`${buttonClass} ${secondaryClass}`}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className={`${buttonClass} ${secondaryClass}`}
        >
          Delete my account
        </button>
      )}
    </section>
  );
}
