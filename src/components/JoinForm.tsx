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
      <label
        htmlFor="meetingUrl"
        className="font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase"
      >
        Meeting URL
      </label>

      <div className="flex flex-col gap-2 sm:flex-row">
        {/* A URL is machine text, so it is typed and read in mono. */}
        <input
          id="meetingUrl"
          name="meetingUrl"
          type="text"
          inputMode="url"
          autoComplete="off"
          placeholder="https://meet.google.com/abc-defg-hij"
          aria-invalid={state.error !== null}
          aria-describedby={state.error !== null ? errorId : undefined}
          className="min-w-0 flex-1 rounded-[7px] border border-edge bg-panel px-3 py-2 font-mono text-xs text-ink outline-none placeholder:text-ink-2/70 focus:border-ink-2"
        />
        <button
          type="submit"
          disabled={pending}
          className="shrink-0 rounded-[7px] border border-ink bg-ink px-4 py-2 text-xs font-medium text-bg transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Starting…" : "Start copilot"}
        </button>
      </div>

      {state.error !== null && (
        <p
          id={errorId}
          role="alert"
          data-testid="join-error"
          className="text-xs text-flag"
        >
          {state.error}
        </p>
      )}
    </form>
  );
}
