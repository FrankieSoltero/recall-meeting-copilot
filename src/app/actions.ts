"use server";

/**
 * Server actions behind the home page.
 *
 * SERVER-ONLY, and that is the point: both actions reach modules that read
 * secrets through `getEnv()` (`RECALL_API_KEY`, `APP_API_TOKEN`). Calling
 * `createBot`/`startReplay` from an action rather than fetching this app's own
 * `/api/*` routes from the browser keeps the app API token on the server —
 * there is no token to embed in client code and none crosses the network.
 *
 * Both actions end in `redirect()`, which signals by throwing a Next-internal
 * error. It is therefore always called OUTSIDE a `try` block: catching it would
 * swallow the navigation and turn a successful create into a silent no-op.
 */

import { redirect } from "next/navigation";
import { z } from "zod";

import { createBot } from "../lib/recall/client";
import { startReplay } from "../lib/replay/engine";

/** Protocols a conferencing URL may legitimately use. */
const ALLOWED_PROTOCOLS = /^https?:$/;

/** Shown for anything that is not an absolute http(s) URL. */
const MEETING_URL_ERROR = "Enter a full meeting link, e.g. https://meet.google.com/abc-defg-hij";

/** Shown when Recall rejects the request; upstream detail stays in the logs. */
const CREATE_FAILED_ERROR = "Could not start the bot. Check the link and try again.";

/**
 * Mirrors the `POST /api/bots` contract: a trimmed, non-empty, absolute http(s)
 * URL. `z.url()` alone accepts `javascript:` and `file:`, so the scheme is
 * narrowed explicitly — this value is operator input forwarded upstream.
 */
const meetingUrlSchema = z
  .string({ error: MEETING_URL_ERROR })
  .trim()
  .min(1, { error: "Paste a meeting link to start the copilot." })
  .pipe(z.url({ error: MEETING_URL_ERROR }))
  // The guard is required: zod still runs this refinement when the piped
  // `z.url()` has already failed, so `new URL()` would throw on the raw input.
  .refine((value) => {
    try {
      return ALLOWED_PROTOCOLS.test(new URL(value).protocol);
    } catch {
      return false;
    }
  }, { error: MEETING_URL_ERROR });

/** `useActionState` state for the join form: the inline error, or `null`. */
export type BotFormState = { error: string | null };

/**
 * Sends a Recall bot into the submitted meeting.
 *
 * @param _prev previous form state; unused — each submission is validated on its
 *        own, and the state exists only to satisfy `useActionState`.
 * @param formData form payload; `meetingUrl` is untrusted operator input.
 * @returns a state carrying the inline error, or never returns (redirects to
 *          `/bots/<id>`) once the bot has been created.
 */
export async function createBotAction(
  _prev: BotFormState,
  formData: FormData,
): Promise<BotFormState> {
  const raw = formData.get("meetingUrl");
  const parsed = meetingUrlSchema.safeParse(typeof raw === "string" ? raw : "");

  if (!parsed.success) {
    // Only the validation message is surfaced — never the offending value.
    return { error: parsed.error.issues[0]?.message ?? MEETING_URL_ERROR };
  }

  let botId: string;
  try {
    botId = (await createBot(parsed.data)).id;
  } catch (cause) {
    console.error("[actions] create-bot failed", cause);
    return { error: CREATE_FAILED_ERROR };
  }

  redirect(`/bots/${encodeURIComponent(botId)}`);
}

/**
 * Starts the recorded demo session and opens its meeting page.
 *
 * Only one replay runs at a time, so a second click is not an error: the caller
 * is sent to the replay that is already streaming rather than being told "no".
 * Either way the result carries the bot id to navigate to.
 *
 * @throws if the recorded session cannot be read — a broken install or a missing
 *         fixture is a real fault and is surfaced, not swallowed.
 */
export async function startReplayAction(): Promise<void> {
  const result = await startReplay();

  if ("error" in result) {
    console.info(`[actions] replay already running; joining ${result.botId}`);
  }

  redirect(`/bots/${encodeURIComponent(result.botId)}`);
}
