/**
 * Bot status webhook ingest: `POST /api/webhooks/recall/status`.
 *
 * Recall signs status deliveries with Svix, so this endpoint verifies the
 * id / timestamp / signature triple against `RECALL_WEBHOOK_SECRET` before it
 * looks at the body. Verification is done by the `svix` library rather than
 * hand-rolled HMAC: it also enforces the timestamp tolerance that makes replay
 * of an old signed body fail.
 *
 * Svix sends that triple under either of two header families — its own
 * `svix-id` / `svix-timestamp` / `svix-signature`, or the Standard Webhooks
 * `webhook-id` / `webhook-timestamp` / `webhook-signature`. Recall's deployment
 * sends the latter, so both are accepted (`svix-*` wins when both are present);
 * the signature bytes are identical either way.
 *
 * Deliveries are deduped by the delivery id, Svix's stable per-message id: a
 * retry (Recall re-sends on any non-2xx, and at-least-once delivery is
 * expected) carries the same id, and must be acknowledged without being
 * dispatched a second time.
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

/** The process-wide set of already-processed delivery ids. */
function deliveryIds(): Set<string> {
  globalThis.__recallStatusDeliveryIds__ ??= new Set<string>();
  return globalThis.__recallStatusDeliveryIds__;
}

/**
 * Record `deliveryId` as processed.
 *
 * @returns `false` if it was already known (i.e. this is a duplicate delivery).
 */
function rememberDelivery(deliveryId: string): boolean {
  const ids = deliveryIds();
  if (ids.has(deliveryId)) return false;

  ids.add(deliveryId);
  // `Set` iterates in insertion order, so the first key is the oldest id.
  while (ids.size > MAX_REMEMBERED_DELIVERIES) {
    const oldest = ids.values().next();
    if (oldest.done === true) break;
    ids.delete(oldest.value);
  }
  return true;
}

/** The signature triple lifted off a delivery, whatever it was named. */
interface SignatureHeaders {
  id: string;
  timestamp: string;
  signature: string;
}

/**
 * The header-name families Svix delivers the signature triple under, in
 * precedence order: Svix's own names first, then Standard Webhooks.
 */
const HEADER_PREFIXES = ["svix", "webhook"] as const;

/**
 * Read the signature triple off `headers`.
 *
 * A family only counts if all three of its headers are present, so a delivery
 * carrying a stray header from the other family cannot produce a spliced triple
 * that fails verification for the wrong reason.
 *
 * @returns `null` when neither family is complete.
 */
function readSignatureHeaders(headers: Headers): SignatureHeaders | null {
  for (const prefix of HEADER_PREFIXES) {
    const id = headers.get(`${prefix}-id`);
    const timestamp = headers.get(`${prefix}-timestamp`);
    const signature = headers.get(`${prefix}-signature`);
    if (id !== null && timestamp !== null && signature !== null) {
      return { id, timestamp, signature };
    }
  }
  return null;
}

export async function POST(req: Request): Promise<Response> {
  const env = getEnv();

  const signed = readSignatureHeaders(req.headers);

  if (signed === null) {
    console.warn(
      "[webhook] status: rejected delivery missing signature headers (svix-* or webhook-*)",
    );
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const deliveryId = signed.id;

  // The signature covers the exact bytes sent, so the body must be read as text
  // and verified before it is parsed.
  const rawBody = await req.text();

  // Constructed outside the try on purpose: a secret that is not a valid Svix
  // key is a server misconfiguration and must surface as a 500, not be
  // misreported as the caller's bad signature.
  const verifier = new Webhook(env.recallWebhookSecret);
  try {
    // Normalized onto the `svix-*` names: the values are what is signed, and
    // the library accepts this family regardless of how the wire named it.
    verifier.verify(rawBody, {
      "svix-id": signed.id,
      "svix-timestamp": signed.timestamp,
      "svix-signature": signed.signature,
    });
  } catch {
    // Never log the signature or the body of an unverified delivery.
    console.warn(
      `[webhook] status: rejected delivery ${deliveryId} with invalid signature`,
    );
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    console.warn(
      `[webhook] status: rejected delivery ${deliveryId} with unparseable body`,
    );
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  // Only signed, parseable deliveries are remembered, so neither a forged id nor
  // a broken body can suppress a later genuine delivery.
  if (!rememberDelivery(deliveryId)) {
    console.warn(`[webhook] status: skipping duplicate delivery ${deliveryId}`);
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
