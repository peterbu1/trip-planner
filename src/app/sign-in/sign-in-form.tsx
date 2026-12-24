"use client";

import { type FormEvent, useState } from "react";
import { authClient } from "../auth-client.ts";
import {
  buttonClass,
  inputClass,
  primaryClass,
  secondaryClass,
} from "../ui.ts";

export function SignInForm({
  google,
  emailLink,
  next,
}: {
  google: boolean;
  emailLink: boolean;
  // A path on this site to open after signing in.
  next: string;
}) {
  const [message, setMessage] = useState<string>();
  const [failed, setFailed] = useState(false);

  async function onEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setFailed(false);
    setMessage(undefined);
    const { error } = await authClient.signIn.magicLink({
      email,
      callbackURL: next,
    });
    if (error) {
      setFailed(true);
      setMessage("Could not send the link. Check the address and try again.");
    } else {
      setMessage("Check your email for a sign-in link.");
    }
  }

  return (
    <div className="space-y-6">
      {emailLink ? (
        <form onSubmit={onEmail} className="space-y-4">
          <label className="flex flex-col gap-1 font-medium">
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              className={inputClass}
            />
          </label>
          <button type="submit" className={`${buttonClass} ${primaryClass}`}>
            Email me a sign-in link
          </button>
        </form>
      ) : null}
      {google ? (
        <button
          type="button"
          className={`${buttonClass} ${secondaryClass}`}
          onClick={() =>
            authClient.signIn.social({ provider: "google", callbackURL: next })
          }
        >
          Continue with Google
        </button>
      ) : null}
      {message ? (
        <p
          role={failed ? "alert" : "status"}
          className={failed ? "font-medium text-red-700" : "font-medium"}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}
