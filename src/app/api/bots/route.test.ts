import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Route tests for `POST /api/bots` and `GET /api/bots`.
 *
 * Two collaborators are isolated:
 *  - the Recall client, because a route test must never make a network call —
 *    it is mocked, and `RecallApiError` is re-exported from the real module so
 *    the 502 mapping is asserted against the genuine error class; and
 *  - the session log, because seeding the store dispatches events and the store
 *    appends each one to disk fire-and-forget.
 *
 * Both the env cache and the `globalThis` store singleton are reset around every
 * test, so no test can observe another's environment or bots.
 */

vi.mock("../../../lib/recall/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/recall/client")>();
  return { ...actual, createBot: vi.fn() };
});

vi.mock("../../../lib/meeting/session-log", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../lib/meeting/session-log")>();
  return { ...actual, appendEvent: vi.fn(async () => {}) };
});

import { __resetEnvForTests } from "../../../lib/env";
import { __resetMeetingStore, dispatch } from "../../../lib/meeting/store";
import type { MeetingEvent } from "../../../lib/recall/events";
import { createBot, RecallApiError } from "../../../lib/recall/client";
import { GET, POST } from "./route";

const APP_API_TOKEN = "test-app-token";
const MEETING_URL = "https://meet.google.com/abc-defg-hij";

/** A complete, valid set of server env vars. Values are test-only fakes. */
const VALID_ENV: Record<string, string> = {
  RECALL_API_KEY: "test-recall-api-key",
  RECALL_REGION: "us-west-2",
  RECALL_WEBHOOK_SECRET: "test-webhook-secret",
  PUBLIC_WEBHOOK_URL: "https://example.test",
  REALTIME_WEBHOOK_TOKEN: "test-realtime-token",
  APP_API_TOKEN,
};

const MANAGED_KEYS = Object.keys(VALID_ENV);

let snapshot: Record<string, string | undefined>;

function postRequest(body: unknown, token?: string): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;

  return new Request("http://localhost/api/bots", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function getRequest(token?: string): Request {
  const headers: Record<string, string> = {};
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;

  return new Request("http://localhost/api/bots", { method: "GET", headers });
}

function statusEvent(botId: string, code: string): MeetingEvent {
  return {
    kind: "status",
    botId,
    code,
    subCode: null,
    updatedAt: "2026-07-30T12:00:00.000Z",
  };
}

beforeEach(() => {
  snapshot = {};
  for (const key of MANAGED_KEYS) {
    snapshot[key] = process.env[key];
  }
  Object.assign(process.env, VALID_ENV);
  __resetEnvForTests();
  __resetMeetingStore();
  vi.mocked(createBot).mockReset();
});

afterEach(() => {
  for (const key of MANAGED_KEYS) {
    const previous = snapshot[key];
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

describe("POST /api/bots", () => {
  it("rejects a request without a bearer token with 401", async () => {
    // Behavior row: "no auth create".
    const response = await POST(postRequest({ meetingUrl: MEETING_URL }));

    expect(response.status).toBe(401);
    expect(vi.mocked(createBot)).not.toHaveBeenCalled();
  });

  it("creates a bot and returns 201 with its id", async () => {
    // Behavior row: "create".
    vi.mocked(createBot).mockResolvedValue({ id: "bot-123" });

    const response = await POST(
      postRequest({ meetingUrl: MEETING_URL }, APP_API_TOKEN),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ botId: "bot-123" });
    expect(vi.mocked(createBot)).toHaveBeenCalledExactlyOnceWith(MEETING_URL);
  });

  it("rejects a body without a usable meetingUrl with 400", async () => {
    // Behavior row: "bad body".
    const missing = await POST(postRequest({}, APP_API_TOKEN));
    expect(missing.status).toBe(400);

    const notAUrl = await POST(
      postRequest({ meetingUrl: "not-a-url" }, APP_API_TOKEN),
    );
    expect(notAUrl.status).toBe(400);

    expect(vi.mocked(createBot)).not.toHaveBeenCalled();
  });

  it("maps a RecallApiError to 502 carrying its message", async () => {
    // Behavior row: "recall down".
    const failure = new RecallApiError(503, "upstream down", "create bot");
    vi.mocked(createBot).mockRejectedValue(failure);

    const response = await POST(
      postRequest({ meetingUrl: MEETING_URL }, APP_API_TOKEN),
    );

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: failure.message });
  });
});

describe("GET /api/bots", () => {
  it("rejects a request without a bearer token with 401", async () => {
    // Behavior row: "no auth list".
    const response = await GET(getRequest());

    expect(response.status).toBe(401);
  });

  it("lists every bot in the store with its ended flag and event count", async () => {
    // Behavior row: "list".
    dispatch("bot-live", statusEvent("bot-live", "in_call_recording"));
    dispatch("bot-done", statusEvent("bot-done", "joining_call"));
    dispatch("bot-done", statusEvent("bot-done", "call_ended"));

    const response = await GET(getRequest(APP_API_TOKEN));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      bots: [
        { botId: "bot-live", ended: false, eventCount: 1 },
        { botId: "bot-done", ended: true, eventCount: 2 },
      ],
    });
  });
});
