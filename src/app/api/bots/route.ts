/**
 * Bot collection routes.
 *
 *  - `POST /api/bots` asks Recall to send a bot into a meeting.
 *  - `GET  /api/bots` lists the meetings this process currently holds state for.
 *
 * SERVER-ONLY. Both handlers are gated on the shared app API token
 * (`Authorization: Bearer <APP_API_TOKEN>`): creating a bot spends money on the
 * operator's Recall account, and the list exposes which meetings are being
 * recorded. An absent, malformed, or wrong token yields 401 before any other
 * work — no body parsing, no upstream call.
 *
 * Error mapping (spec §6): a bad request body is the caller's fault (400) and a
 * rejected Recall call is an upstream fault (502). Recall's message is passed
 * through on 502 because it is operator-facing diagnostic text; it contains the
 * upstream status and body, never credentials. Anything unexpected degrades to a
 * generic 500 so internal details never reach the client.
 */

import { z } from "zod";

import { requireBearer } from "../../../lib/auth";
import { getEnv } from "../../../lib/env";
import { listBots } from "../../../lib/meeting/store";
import { createBot, RecallApiError } from "../../../lib/recall/client";

/** Protocols a conferencing URL may legitimately use. */
const ALLOWED_PROTOCOLS = /^https?:$/;

const MEETING_URL_ERROR = "meetingUrl must be an absolute http(s) URL";

const createBotBodySchema = z.object({
  meetingUrl: z
    .string({ error: "meetingUrl is required" })
    .trim()
    .min(1, { error: "meetingUrl must not be empty" })
    .pipe(z.url({ error: MEETING_URL_ERROR }))
    // `z.url()` accepts any scheme, including `javascript:` and `file:`; the
    // value is operator input that is forwarded upstream, so it is narrowed to
    // the two schemes a meeting link can actually use.
    // The guard is required: zod still runs this check when the piped `z.url()`
    // has already failed, so `new URL()` would throw on the raw input.
    .refine((value) => {
      try {
        return ALLOWED_PROTOCOLS.test(new URL(value).protocol);
      } catch {
        return false;
      }
    }, { error: MEETING_URL_ERROR }),
});

/** JSON error response. `message` must never contain secrets. */
function errorResponse(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

/**
 * Creates a Recall bot for the supplied meeting URL.
 *
 * @returns 201 `{ botId }`; 401 unauthenticated; 400 invalid body; 502 when
 *          Recall rejects the request; 500 on any other failure.
 */
export async function POST(req: Request): Promise<Response> {
  if (!requireBearer(req, getEnv().appApiToken)) {
    return errorResponse(401, "Unauthorized");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse(400, "Request body must be valid JSON.");
  }

  const parsed = createBotBodySchema.safeParse(body);
  if (!parsed.success) {
    // Only the validation message is echoed — never the offending value, which
    // is unvalidated caller input.
    return errorResponse(400, parsed.error.issues[0]?.message ?? MEETING_URL_ERROR);
  }

  try {
    const bot = await createBot(parsed.data.meetingUrl);
    return Response.json({ botId: bot.id }, { status: 201 });
  } catch (cause) {
    if (cause instanceof RecallApiError) {
      console.error("[api/bots] Recall rejected create-bot", cause);
      return errorResponse(502, cause.message);
    }

    console.error("[api/bots] create-bot failed", cause);
    return errorResponse(500, "Failed to create bot.");
  }
}

/**
 * Lists every bot this process has seen events for.
 *
 * @returns 200 `{ bots: [{ botId, ended, eventCount }] }`; 401 unauthenticated.
 */
export async function GET(req: Request): Promise<Response> {
  if (!requireBearer(req, getEnv().appApiToken)) {
    return errorResponse(401, "Unauthorized");
  }

  return Response.json({ bots: listBots() });
}
