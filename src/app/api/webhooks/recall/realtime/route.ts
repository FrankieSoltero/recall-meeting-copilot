/**
 * Real-time webhook ingest: `POST /api/webhooks/recall/realtime?token=...`.
 *
 * Recall's `realtime_endpoints` configuration is URL-only — it carries no
 * signing secret — so this endpoint authenticates with a shared query-string
 * token compared in constant time. (The Svix-signed status endpoint is the one
 * that verifies a signature.)
 *
 * Response policy, which is what decides whether Recall retries a delivery:
 *  - 401 — bad or missing token. Nothing is read, nothing is dispatched.
 *  - 400 — the body is not valid JSON. This is the ONLY 400: it is the only
 *    failure a retry could plausibly fix on Recall's side.
 *  - 200 — everything else, including payloads we recognise but cannot use.
 *    A parseable-but-unsupported event is logged and skipped rather than
 *    retried forever, and a downstream failure is logged rather than surfaced,
 *    because re-delivering it would not make it succeed.
 */

import { requireQueryToken } from "../../../../../lib/auth";
import { getEnv } from "../../../../../lib/env";
import { dispatch } from "../../../../../lib/meeting/store";
import { normalizeRealtimeEvent } from "../../../../../lib/recall/events";

// `node:crypto` (constant-time token compare) requires the Node runtime, and a
// webhook must never be served from a cache.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Grep anchor for the live-capture workflow: with `DEBUG_RAW_WEBHOOK=1`, every
 * accepted body is re-emitted as a single compact JSON line on stderr, so a
 * real session can be captured to a fixture file with a one-line grep.
 */
const RAW_WEBHOOK_LOG_PREFIX = "RAW_WEBHOOK ";

/**
 * Emit the authenticated raw body as exactly one stderr line. Re-serializing
 * (rather than echoing the request text) guarantees the single-line shape the
 * capture workflow greps for, whatever whitespace the sender used.
 */
function logRawBody(body: unknown): void {
  try {
    console.error(`${RAW_WEBHOOK_LOG_PREFIX}${JSON.stringify(body)}`);
  } catch (cause) {
    // Debug instrumentation must never be able to fail an ingest.
    console.error("[webhook] realtime: raw-body logging failed", cause);
  }
}

export async function POST(req: Request): Promise<Response> {
  const env = getEnv();

  if (!requireQueryToken(req.url, env.realtimeWebhookToken)) {
    // Never log the supplied token — it is a credential guess.
    console.warn("[webhook] realtime: rejected delivery with invalid token");
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    console.warn("[webhook] realtime: rejected delivery with unparseable body");
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  if (process.env.DEBUG_RAW_WEBHOOK === "1") {
    logRawBody(body);
  }

  // Never throws: unknown event types and malformed payloads come back as
  // `null`, already logged by the normalizer.
  const event = normalizeRealtimeEvent(body);
  if (event === null) {
    return Response.json({ ok: true });
  }

  try {
    dispatch(event.botId, event);
  } catch (cause) {
    // `dispatch` is documented not to throw; if that ever changes, the delivery
    // is still acknowledged rather than retried into the same failure.
    console.error(
      `[webhook] realtime: dispatch failed for bot ${event.botId}`,
      cause,
    );
  }

  return Response.json({ ok: true });
}
