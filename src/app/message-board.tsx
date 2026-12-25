"use client";

import { type FormEvent, useState } from "react";
import type { PublicState } from "../public-state.ts";
import { postMessageAction, removeMessageAction } from "../server/actions.ts";
import { maxMessageLength } from "../vote-input.ts";
import { buttonClass, inputClass, primaryClass, secondaryClass } from "./ui.ts";

// The group's one board. Messages are shown as text, never as HTML. The draft
// lives here, so a refresh of the page's data never clears it.
export function MessageBoard({
  groupId,
  messages,
  onState,
}: {
  groupId: string;
  messages: PublicState["messages"];
  onState: (state: PublicState) => void;
}) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = await postMessageAction(groupId, draft);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    setDraft("");
    onState(result.state);
  }

  async function onDelete(id: number) {
    const result = await removeMessageAction(groupId, id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError("");
    onState(result.state);
  }

  return (
    <section aria-label="Message board" className="space-y-4">
      <h2 className="text-xl font-semibold">Message board</h2>
      <p className="text-sm text-slate-700">
        Only members of this group can read and post. Messages are plain text.
      </p>
      {messages.length === 0 ? (
        <p>No messages yet.</p>
      ) : (
        <ul aria-label="Messages" className="space-y-2">
          {messages.map((message) => (
            <li
              key={message.id}
              className="space-y-1 rounded-md border border-slate-300 p-3"
            >
              <p className="text-sm text-slate-700">
                <strong>{message.author}</strong>{" "}
                <time dateTime={message.createdAt} suppressHydrationWarning>
                  {new Date(message.createdAt).toLocaleString()}
                </time>
              </p>
              <p className="whitespace-pre-wrap break-words">{message.body}</p>
              {message.canDelete && (
                <button
                  type="button"
                  aria-label={`Delete message by ${message.author}`}
                  className={`${buttonClass} ${secondaryClass}`}
                  onClick={() => onDelete(message.id)}
                >
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={onSubmit} noValidate className="space-y-2">
        <label className="flex flex-col gap-1 font-medium">
          Write a message
          <textarea
            value={draft}
            maxLength={maxMessageLength}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            className={`${inputClass} py-2`}
          />
        </label>
        <button type="submit" className={`${buttonClass} ${primaryClass}`}>
          Post message
        </button>
        {error && (
          <p role="alert" className="font-medium text-red-700">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
