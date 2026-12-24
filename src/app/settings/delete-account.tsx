"use client";

import { useState } from "react";
import { deleteAccountAction } from "../../server/actions.ts";
import { buttonClass, secondaryClass } from "../ui.ts";

export function DeleteAccount() {
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold">Delete account</h2>
      <p>
        This deletes your account, your trip, and every friend, stay and cost
        under it. It cannot be undone.
      </p>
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
