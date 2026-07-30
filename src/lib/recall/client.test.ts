import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { __resetEnvForTests } from "../env";
import {
  createBot,
  getBot,
  RecallApiError,
  TRANSCRIPT_PROVIDER,
} from "./client";

/**
 * Test-only env fakes. `PUBLIC_WEBHOOK_URL` must be an absolute URL because
 * `getEnv()` validates it as one.
 */
const TEST_ENV: Record<string, string> = {
  RECALL_API_KEY: "test-recall-api-key",
  RECALL_REGION: "us-west-2",
  RECALL_WEBHOOK_SECRET: "test-webhook-secret",
  PUBLIC_WEBHOOK_URL: "https://example.ngrok.app",
  REALTIME_WEBHOOK_TOKEN: "test-realtime-token",
  APP_API_TOKEN: "test-app-token",
};

const BASE_URL = "https://us-west-2.recall.ai/api/v1";
const MEETING_URL = "https://meet.google.com/abc-defg-hij";

let snapshot: Record<string, string | undefined>;
let fetchMock: ReturnType<typeof vi.fn>;

/** Builds a real `Response` so the client is exercised against the WHATWG API. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** Reads the JSON body the client sent on call `index` (0-based). */
function requestBody(index: number): unknown {
  const init = fetchMock.mock.calls[index][1] as RequestInit;
  return JSON.parse(String(init.body));
}

/** Reads a request header the client sent on call `index` (0-based). */
function requestHeaders(index: number): Record<string, string> {
  const init = fetchMock.mock.calls[index][1] as RequestInit;
  return init.headers as Record<string, string>;
}

beforeEach(() => {
  snapshot = {};
  for (const key of Object.keys(TEST_ENV)) {
    snapshot[key] = process.env[key];
  }
  Object.assign(process.env, TEST_ENV);
  __resetEnvForTests();

  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  for (const [key, previous] of Object.entries(snapshot)) {
    if (previous === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous;
    }
  }
  __resetEnvForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("createBot", () => {
  it("POSTs the exact Recall create-bot body with the raw API key header", async () => {
    // Behavior row: "create bot".
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "bot_123" }));

    const result = await createBot(MEETING_URL);

    expect(result).toEqual({ id: "bot_123" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE_URL}/bot/`);
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("POST");

    expect(requestBody(0)).toEqual({
      meeting_url: MEETING_URL,
      bot_name: "Recall Copilot Demo",
      recording_config: {
        // Referenced, never literal: a provider swap changes one constant.
        transcript: { provider: TRANSCRIPT_PROVIDER },
        realtime_endpoints: [
          {
            type: "webhook",
            url: "https://example.ngrok.app/api/webhooks/recall/realtime?token=test-realtime-token",
            events: [
              "transcript.data",
              "transcript.partial_data",
              "participant_events.join",
              "participant_events.leave",
              "participant_events.chat_message",
            ],
          },
        ],
      },
    });
  });

  it("sends the raw API key with no scheme prefix", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "bot_123" }));

    await createBot(MEETING_URL);

    const headers = requestHeaders(0);
    expect(headers.Authorization).toBe("test-recall-api-key");
    expect(headers["Content-Type"]).toBe("application/json");
  });
});

describe("getBot", () => {
  it("GETs the bot and extracts the media shortcut download URLs", async () => {
    // Behavior row: "get bot".
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        id: "bot_123",
        recordings: [
          {
            media_shortcuts: {
              video_mixed: {
                data: { download_url: "https://cdn.test/video.mp4" },
              },
              transcript: {
                data: { download_url: "https://cdn.test/transcript.json" },
              },
            },
          },
        ],
      }),
    );

    const bot = await getBot("bot_123");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE_URL}/bot/bot_123/`);
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("GET");
    expect(bot.id).toBe("bot_123");
    expect(bot.videoUrl).toBe("https://cdn.test/video.mp4");
    expect(bot.transcriptUrl).toBe("https://cdn.test/transcript.json");
    expect(bot.raw).toMatchObject({ id: "bot_123" });
  });

  it("returns null URLs when the bot has no recordings yet", async () => {
    // Behavior row: "get bot" — missing `recordings` must not throw.
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "bot_123" }));

    const bot = await getBot("bot_123");

    expect(bot).toMatchObject({
      id: "bot_123",
      videoUrl: null,
      transcriptUrl: null,
    });
  });

  it("returns null for a shortcut that is present but incomplete", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        id: "bot_123",
        recordings: [
          {
            media_shortcuts: {
              video_mixed: null,
              transcript: { data: {} },
            },
          },
        ],
      }),
    );

    const bot = await getBot("bot_123");

    expect(bot.videoUrl).toBeNull();
    expect(bot.transcriptUrl).toBeNull();
  });

  it("percent-encodes the bot id in the request path", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ id: "a/b" }));

    await getBot("a/b");

    expect(fetchMock.mock.calls[0][0]).toBe(`${BASE_URL}/bot/a%2Fb/`);
  });
});

describe("error handling", () => {
  it("throws RecallApiError on 4xx without retrying", async () => {
    // Behavior row: "4xx".
    fetchMock.mockResolvedValueOnce(
      new Response("invalid api key", { status: 401 }),
    );

    const error = await createBot(MEETING_URL).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecallApiError);
    expect((error as RecallApiError).status).toBe(401);
    expect((error as RecallApiError).body).toBe("invalid api key");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries once on 5xx and succeeds on the second attempt", async () => {
    // Behavior row: "5xx".
    fetchMock
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(jsonResponse({ id: "bot_123" }));

    const result = await createBot(MEETING_URL);

    expect(result).toEqual({ id: "bot_123" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws RecallApiError after two consecutive 5xx responses", async () => {
    // Behavior row: "5xx twice".
    fetchMock
      .mockResolvedValueOnce(new Response("bad gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response("still bad", { status: 502 }));

    const error = await getBot("bot_123").catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(RecallApiError);
    expect((error as RecallApiError).status).toBe(502);
    expect((error as RecallApiError).body).toBe("still bad");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never leaks the API key in the error message", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("invalid api key", { status: 401 }),
    );

    const error = (await createBot(MEETING_URL).catch(
      (caught: unknown) => caught,
    )) as RecallApiError;

    expect(error.message).not.toContain("test-recall-api-key");
  });
});

describe("TRANSCRIPT_PROVIDER", () => {
  it("is the single source of truth for the transcript provider", () => {
    // Pins the exact wire shape. Live-verified: without `mode`, Recall buffers
    // ~130s of speech into one `transcript.data` and emits no partials at all,
    // so the real-time pane stays empty for minutes. Live-verified too: in
    // low-latency mode Recall 400s unless `language_code` is present.
    expect(TRANSCRIPT_PROVIDER).toEqual({
      recallai_streaming: {
        mode: "prioritize_low_latency",
        language_code: "en",
      },
    });
  });

  it("requests low-latency streaming with the English language_code it requires", () => {
    expect(TRANSCRIPT_PROVIDER.recallai_streaming.mode).toBe(
      "prioritize_low_latency",
    );
    // Recall's enum accepts "en" only — "en-US" and "english" are rejected as
    // invalid choices, so this value is load-bearing, not cosmetic.
    expect(TRANSCRIPT_PROVIDER.recallai_streaming.language_code).toBe("en");
  });
});
