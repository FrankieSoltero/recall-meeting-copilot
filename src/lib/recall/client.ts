/**
 * Typed client for the Recall.ai REST API.
 *
 * SERVER-ONLY. This module reads `RECALL_API_KEY` via `getEnv()`; importing it
 * from client code would both throw at runtime and risk bundling the key. Every
 * caller must be a route handler, server component, or server action.
 *
 * Transport notes:
 *  - Base URL is region-scoped: `https://${RECALL_REGION}.recall.ai/api/v1`.
 *  - Recall authenticates with the RAW API key in `Authorization` — there is no
 *    `Bearer`/`Token` prefix. Adding one yields 401.
 *  - Retry policy is deliberately minimal: one retry on 5xx (Recall's own
 *    transient failures), never on 4xx (our request is wrong; retrying it is
 *    just a second wrong request).
 */

import { getEnv } from "../env";

/**
 * Transcript provider sent in `recording_config.transcript.provider`.
 *
 * Single source of truth: swapping providers (e.g. to a different STT vendor)
 * changes this constant only. Tests reference it rather than the literal, so a
 * swap requires no test edits.
 *
 * Both fields are load-bearing, each confirmed against the live API:
 *
 *  - `mode` is NOT optional in practice. With no options
 *    (`{ recallai_streaming: {} }`) Recall buffered 130 seconds of speech into a
 *    SINGLE `transcript.data` event of 126 words and emitted ZERO
 *    `transcript.partial_data` events — the real-time pane stayed empty for over
 *    two minutes and then dumped one block. `prioritize_low_latency` makes
 *    Recall emit granular finals plus live partials, which is what the
 *    transcript pane renders.
 *  - `language_code` is REQUIRED once low-latency mode is set. Omitting it makes
 *    Recall reject create-bot with HTTP 400 and
 *    `"language_code other than english is not supported in low latency mode"`.
 *    The accepted enum value is exactly `"en"`; probing the validator showed
 *    `"en-US"` and `"english"` both come back as `is not a valid choice`.
 */
export const TRANSCRIPT_PROVIDER = {
  recallai_streaming: {
    mode: "prioritize_low_latency",
    language_code: "en",
  },
} as const;

/** Display name Recall shows for the bot in the meeting participant list. */
const BOT_NAME = "Recall Copilot Demo";

/** Real-time events subscribed on the webhook endpoint. */
const REALTIME_EVENTS = [
  "transcript.data",
  "transcript.partial_data",
  "participant_events.join",
  "participant_events.leave",
  "participant_events.chat_message",
] as const;

/** Path of the real-time webhook receiver, relative to `PUBLIC_WEBHOOK_URL`. */
const REALTIME_WEBHOOK_PATH = "/api/webhooks/recall/realtime";

/** Total attempts per request: the initial call plus at most one 5xx retry. */
const MAX_ATTEMPTS = 2;

/** A Recall response that was not 2xx. Carries status and raw body for logs. */
export class RecallApiError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string, context: string) {
    // The message intentionally contains only the request context, the status,
    // and Recall's own body — never credentials or request headers.
    super(`Recall API ${context} failed with status ${status}: ${body}`);
    this.name = "RecallApiError";
    this.status = status;
    this.body = body;
  }
}

/** Normalized view of a Recall bot, with media shortcuts flattened. */
export type BotDetails = {
  id: string;
  /** Mixed-video download URL, or `null` until the recording is ready. */
  videoUrl: string | null;
  /** Transcript download URL, or `null` until the transcript is ready. */
  transcriptUrl: string | null;
  /** Unmodified Recall payload, for debugging and forward compatibility. */
  raw: unknown;
};

function baseUrl(): string {
  return `https://${getEnv().recallRegion}.recall.ai/api/v1`;
}

/** Absolute URL Recall posts real-time events to, including its auth token. */
function realtimeEndpointUrl(): string {
  const env = getEnv();
  const origin = env.publicWebhookUrl.replace(/\/+$/, "");
  const token = encodeURIComponent(env.realtimeWebhookToken);
  return `${origin}${REALTIME_WEBHOOK_PATH}?token=${token}`;
}

/**
 * Performs a Recall request, retrying once on 5xx.
 *
 * @param path    Path below the API base, e.g. `/bot/`.
 * @param init    Fetch init; `Authorization` and `Content-Type` are added here.
 * @param context Human-readable operation name used in error messages only.
 * @throws {RecallApiError} on any non-2xx response (after the retry budget).
 */
async function recallFetch(
  path: string,
  init: RequestInit,
  context: string,
): Promise<unknown> {
  const url = `${baseUrl()}${path}`;
  const headers: Record<string, string> = {
    // Recall expects the raw key — no scheme prefix.
    Authorization: getEnv().recallApiKey,
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  let lastError: RecallApiError | undefined;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const response = await fetch(url, { ...init, headers });

    if (response.ok) {
      return (await response.json()) as unknown;
    }

    const body = await response.text();
    lastError = new RecallApiError(response.status, body, context);

    // 4xx is a client-side defect: the identical retry would fail identically.
    if (response.status < 500) {
      throw lastError;
    }
  }

  throw lastError as RecallApiError;
}

/** Narrows an unknown value to an indexable record. */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Reads `recordings[0].media_shortcuts.<key>.data.download_url`.
 *
 * Recall populates shortcuts asynchronously, so every level may legitimately be
 * absent while a meeting is still in progress. Any gap yields `null` — never a
 * throw.
 */
function mediaShortcutUrl(payload: unknown, key: string): string | null {
  const root = asRecord(payload);
  const recordings = root?.recordings;
  if (!Array.isArray(recordings) || recordings.length === 0) {
    return null;
  }

  const shortcuts = asRecord(asRecord(recordings[0])?.media_shortcuts);
  const data = asRecord(asRecord(shortcuts?.[key])?.data);
  const url = data?.download_url;

  return typeof url === "string" && url.length > 0 ? url : null;
}

/**
 * Creates a Recall bot that joins `meetingUrl` and streams real-time transcript
 * and participant events to this app's webhook.
 *
 * @param meetingUrl Conferencing URL supplied by the operator.
 * @returns The new bot's id.
 * @throws {RecallApiError} if Recall rejects the request.
 */
export async function createBot(meetingUrl: string): Promise<{ id: string }> {
  const body = {
    meeting_url: meetingUrl,
    bot_name: BOT_NAME,
    recording_config: {
      transcript: { provider: TRANSCRIPT_PROVIDER },
      realtime_endpoints: [
        {
          type: "webhook",
          url: realtimeEndpointUrl(),
          events: [...REALTIME_EVENTS],
        },
      ],
    },
  };

  const payload = await recallFetch(
    "/bot/",
    { method: "POST", body: JSON.stringify(body) },
    "create bot",
  );

  const id = asRecord(payload)?.id;
  if (typeof id !== "string" || id.length === 0) {
    throw new Error("Recall create-bot response did not contain a bot id.");
  }

  return { id };
}

/**
 * Retrieves a bot and flattens its media shortcuts.
 *
 * @param botId Recall bot id.
 * @returns Bot details; `videoUrl`/`transcriptUrl` are `null` until ready.
 * @throws {RecallApiError} if Recall rejects the request.
 */
export async function getBot(botId: string): Promise<BotDetails> {
  const payload = await recallFetch(
    `/bot/${encodeURIComponent(botId)}/`,
    { method: "GET" },
    "get bot",
  );

  const id = asRecord(payload)?.id;

  return {
    id: typeof id === "string" ? id : botId,
    videoUrl: mediaShortcutUrl(payload, "video_mixed"),
    transcriptUrl: mediaShortcutUrl(payload, "transcript"),
    raw: payload,
  };
}
