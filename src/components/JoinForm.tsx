"use client";

/**
 * Meeting-join form for the home page.
 *
 * Client component only because it needs `useActionState` to render the inline
 * error and the pending state; the work itself happens in `createBotAction` on
 * the server, so no Recall credential or app token is ever bundled here.
 *
 * The input is deliberately `type="text"` rather than `type="url"`: native URL
 * validation would intercept a bad value with a browser bubble and the server's
 * own validation — the authority, since a client check is trivially bypassed —
 * would never run or be seen.
 */

import { useActionState } from "react";

import { createBotAction, type BotFormState } from "../app/actions";

const INITIAL_STATE: BotFormState = { error: null };

export function JoinForm() {
  const [state, formAction, pending] = useActionState(createBotAction, INITIAL_STATE);
  const errorId = "join-form-error";

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <label htmlFor="meetingUrl" className="text-sm font-medium">
        Meeting URL
      </label>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="meetingUrl"
          name="meetingUrl"
          type="text"
          inputMode="url"
          autoComplete="off"
          placeholder="https://meet.google.com/abc-defg-hij"
          aria-invalid={state.error !== null}
          aria-describedby={state.error !== null ? errorId : undefined}
          className="flex-1 rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-black/40 focus:border-black/40 dark:border-white/20 dark:placeholder:text-white/35 dark:focus:border-white/50"
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Starting…" : "Start copilot"}
        </button>
      </div>

      {state.error !== null && (
        <p
          id={errorId}
          role="alert"
          data-testid="join-error"
          className="text-sm text-red-600 dark:text-red-400"
        >
          {state.error}
        </p>
      )}
    </form>
  );
}
