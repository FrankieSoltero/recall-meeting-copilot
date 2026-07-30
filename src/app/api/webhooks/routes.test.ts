/**
 * Contract tests for the two Recall webhook ingest routes.
 *
 * The handlers are exercised the way Next.js invokes them — as exported `POST`
 * functions taking a `Request` — so no server, no fetch and no mocking of the
 * framework is involved. Signatures are produced with the real `svix` signer
 * against a test secret, so the verification path under test is the production
 * one rather than a stub.
 *
 * The assertions are made against the shared meeting store (`getState`,
 * `listBots`): "no dispatch" means the store never learned about the bot, which
 * is the property that actually matters for a rejected delivery.
 */

import { Webhook } from "svix";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { __resetEnvForTests } from "../../../lib/env";
import {
  __resetMeetingStore,
  getState,
  listBots,
} from "../../../lib/meeting/store";
import statusFixture from "../../../../fixtures/raw/bot.in_call_recording.json";
import transcriptFixture from "../../../../fixtures/raw/transcript.data.json";

import { POST as realtimePost } from "./recall/realtime/route";
import { POST as statusPost } from "./recall/status/route";

/** Base64 body is what `Webhook` expects after the `whsec_` prefix. */
const TEST_WEBHOOK_SECRET = `whsec_${Buffer.from(
  "recall-tech-test-webhook-secret",
).toString("base64")}`;

const TEST_REALTIME_TOKEN = "test-realtime-token";

/** Complete, valid server environment. Every value is a test-only fake. */
const TEST_ENV: Record<string, string> = {
  RECALL_API_KEY: "test-recall-api-key",
  RECALL_REGION: "us-west-2",
  RECALL_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
  PUBLIC_WEBHOOK_URL: "https://example.test/api/webhooks/recall",
  REALTIME_WEBHOOK_TOKEN: TEST_REALTIME_TOKEN,
  APP_API_TOKEN: "test-app-token",
};

const MANAGED_KEYS = [...Object.keys(TEST_ENV), "DEBUG_RAW_WEBHOOK"];

const REALTIME_URL = `https://app.test/api/webhooks/recall/realtime?token=${TEST_REALTIME_TOKEN}`;
const STATUS_URL = "https://app.test/api/webhooks/recall/status";

/** Both fixtures describe the same bot. */
const BOT_ID: string = transcriptFixture.data.bot.id;

const signer = new Webhook(TEST_WEBHOOK_SECRET);

let envSnapshot: Record<string, string | undefined>;

/** A realtime POST with an arbitrary raw body, signed by nothing. */
function realtimeRequest(body: string, url: string = REALTIME_URL): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}

/** A status POST carrying genuine Svix headers for `body` and `msgId`. */
function signedStatusRequest(body: string, msgId: string): Request {
  const timestamp = new Date();
  return new Request(STATUS_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": msgId,
      "svix-timestamp": String(Math.floor(timestamp.getTime() / 1000)),
      "svix-signature": signer.sign(msgId, timestamp, body),
    },
    body,
  });
}

beforeEach(() => {
  envSnapshot = {};
  for (const key of MANAGED_KEYS) {
    envSnapshot[key] = process.env[key];
    delete process.env[key];
  }
  Object.assign(process.env, TEST_ENV);
  __resetEnvForTests();
  __resetMeetingStore();
  // The normalizers and handlers log skips and rejections by design; keep the
  // suite output readable without hiding assertion-relevant calls.
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  for (const key of MANAGED_KEYS) {
    const previous = envSnapshot[key];
    if (previous === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous;
    }
  }
  __resetEnvForTests();
  __resetMeetingStore();
  vi.restoreAllMocks();
});

describe("POST /api/webhooks/recall/realtime", () => {
  it("rejects a wrong query token with 401 and dispatches nothing", async () => {
    const response = await realtimePost(
      realtimeRequest(
        JSON.stringify(transcriptFixture),
        "https://app.test/api/webhooks/recall/realtime?token=wrong-token",
      ),
    );

    expect(response.status).toBe(401);
    expect(getState(BOT_ID)).toBeNull();
    expect(listBots()).toEqual([]);
  });

  it("accepts a valid transcript payload and dispatches one utterance", async () => {
    const response = await realtimePost(
      realtimeRequest(JSON.stringify(transcriptFixture)),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });

    const state = getState(BOT_ID);
    expect(state?.utterances).toHaveLength(1);
    expect(state?.utterances[0].text).toBe("Good morning everyone.");
  });

  it("rejects a body that is not valid JSON with 400", async () => {
    const response = await realtimePost(realtimeRequest("{"));

    expect(response.status).toBe(400);
    expect(listBots()).toEqual([]);
  });

  it("acknowledges an unsupported event type with 200 and dispatches nothing", async () => {
    const response = await realtimePost(
      realtimeRequest(
        JSON.stringify({
          event: "audio_mixed_raw.data",
          data: { bot: { id: BOT_ID }, data: {} },
        }),
      ),
    );

    expect(response.status).toBe(200);
    expect(getState(BOT_ID)).toBeNull();
    expect(listBots()).toEqual([]);
  });

  it("logs the raw body to stderr as one line when DEBUG_RAW_WEBHOOK=1", async () => {
    process.env.DEBUG_RAW_WEBHOOK = "1";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await realtimePost(
      realtimeRequest(JSON.stringify(transcriptFixture)),
    );

    expect(response.status).toBe(200);
    const logged = errorSpy.mock.calls
      .map((call) => String(call[0]))
      .filter((line) => line.startsWith("RAW_WEBHOOK "));
    expect(logged).toHaveLength(1);
    expect(logged[0]).not.toContain("\n");
    expect(JSON.parse(logged[0].slice("RAW_WEBHOOK ".length))).toEqual(
      transcriptFixture,
    );
  });
});

describe("POST /api/webhooks/recall/status", () => {
  it("rejects an invalid Svix signature with 401 and dispatches nothing", async () => {
    const body = JSON.stringify(statusFixture);
    const response = await statusPost(
      new Request(STATUS_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "svix-id": "msg_bad_signature",
          "svix-timestamp": String(Math.floor(Date.now() / 1000)),
          "svix-signature": "v1,bm90LWEtcmVhbC1zaWduYXR1cmU=",
        },
        body,
      }),
    );

    expect(response.status).toBe(401);
    expect(getState(BOT_ID)).toBeNull();
    expect(listBots()).toEqual([]);
  });

  it("accepts a correctly signed status event and dispatches it", async () => {
    const body = JSON.stringify(statusFixture);
    const response = await statusPost(signedStatusRequest(body, "msg_status_1"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });

    const state = getState(BOT_ID);
    expect(state?.statuses.map((entry) => entry.code)).toContain(
      "in_call_recording",
    );
  });

  it("acknowledges a replayed svix-id with 200 without dispatching twice", async () => {
    const body = JSON.stringify(statusFixture);
    const msgId = "msg_status_duplicate";

    const first = await statusPost(signedStatusRequest(body, msgId));
    expect(first.status).toBe(200);
    const afterFirst = getState(BOT_ID);
    expect(afterFirst?.statuses).toHaveLength(1);

    const second = await statusPost(signedStatusRequest(body, msgId));

    expect(second.status).toBe(200);
    expect(getState(BOT_ID)?.statuses).toHaveLength(1);
    expect(listBots()[0]?.eventCount).toBe(1);
  });
});
