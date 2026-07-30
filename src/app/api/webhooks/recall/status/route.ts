/**
 * Bot status webhook ingest: `POST /api/webhooks/recall/status`.
 *
 * Recall signs status deliveries with Svix, so this endpoint verifies the
 * `svix-id` / `svix-timestamp` / `svix-signature` triple against
 * `RECALL_WEBHOOK_SECRET` before it looks at the body. Verification is done by
 * the `svix` library rather than hand-rolled HMAC: it also enforces the
 * timestamp tolerance that makes replay of an old signed body fail.
 *
 * Deliveries are deduped by `svix-id`, Svix's stable per-message id: a retry
 * (Recall re-sends on any non-2xx, and at-least-once delivery is expected)
 * carries the same id, and must be acknowledged without being dispatched a
 * second time.
 *
 * Response policy mirrors the real-time route: 401 for a bad signature, 400
 * only for a body that is not valid JSON, 200 for everything else — including
 * duplicates and payloads that normalize to `null`.
 */

import { Webhook } from "svix";

import { getEnv } from "../../../../../lib/env";
import { dispatch } from "../../../../../lib/meeting/store";
import { normalizeStatusEvent } from "../../../../../lib/recall/events";

// `svix` verification is Node-only, and a webhook must never be cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Upper bound on remembered delivery ids. Dedupe only has to cover Recall's
 * retry window, so the set is capped and evicted oldest-first: an unbounded set
 * on a long-lived process is a slow memory leak.
 */
const MAX_REMEMBERED_DELIVERIES = 5_000;

declare global {
  // Stashed on `globalThis` for the same reason as the meeting store: Next.js
  // re-evaluates route module scope across dev reloads, and a plain module-level
  // Set would be silently recreated — reopening the duplicate window.
  var __recallStatusDeliveryIds__: Set<string> | undefined;
}

/** The process-wide set of already-processed `svix-id`s. */
function deliveryIds(): Set<string> {
  globalThis.__recallStatusDeliveryIds__ ??= new Set<string>();
  return globalThis.__recallStatusDeliveryIds__;
}

/**
 * Record `svixId` as processed.
 *
 * @returns `false` if it was already known (i.e. this is a duplicate delivery).
 */
function rememberDelivery(svixId: string): boolean {
  const ids = deliveryIds();
  if (ids.has(svixId)) return false;

  ids.add(svixId);
  // `Set` iterates in insertion order, so the first key is the oldest id.
  while (ids.size > MAX_REMEMBERED_DELIVERIES) {
    const oldest = ids.values().next();
    if (oldest.done === true) break;
    ids.delete(oldest.value);
  }
  return true;
}

export async function POST(req: Request): Promise<Response> {
  const env = getEnv();

  const svixId = req.headers.get("svix-id");
  const svixTimestamp = req.headers.get("svix-timestamp");
  const svixSignature = req.headers.get("svix-signature");

  if (svixId === null || svixTimestamp === null || svixSignature === null) {
    console.warn("[webhook] status: rejected delivery missing Svix headers");
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  // The signature covers the exact bytes sent, so the body must be read as text
  // and verified before it is parsed.
  const rawBody = await req.text();

  // Constructed outside the try on purpose: a secret that is not a valid Svix
  // key is a server misconfiguration and must surface as a 500, not be
  // misreported as the caller's bad signature.
  const verifier = new Webhook(env.recallWebhookSecret);
  try {
    verifier.verify(rawBody, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    });
  } catch {
    // Never log the signature or the body of an unverified delivery.
    console.warn(
      `[webhook] status: rejected delivery ${svixId} with invalid signature`,
    );
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    console.warn(
      `[webhook] status: rejected delivery ${svixId} with unparseable body`,
    );
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  // Only signed, parseable deliveries are remembered, so neither a forged id nor
  // a broken body can suppress a later genuine delivery.
  if (!rememberDelivery(svixId)) {
    console.warn(`[webhook] status: skipping duplicate delivery ${svixId}`);
    return Response.json({ ok: true });
  }

  // Never throws: non-`bot.*` and malformed payloads come back as `null`,
  // already logged by the normalizer.
  const event = normalizeStatusEvent(body);
  if (event === null) {
    return Response.json({ ok: true });
  }

  try {
    dispatch(event.botId, event);
  } catch (cause) {
    // `dispatch` is documented not to throw; if that ever changes, the delivery
    // is still acknowledged rather than retried into the same failure.
    console.error(
      `[webhook] status: dispatch failed for bot ${event.botId}`,
      cause,
    );
  }

  return Response.json({ ok: true });
}
