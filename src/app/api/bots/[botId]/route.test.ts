import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The store persists every dispatched event to a JSONL file. These tests seed
// state through `dispatch`, so that filesystem write is stubbed out: this file
// asserts on HTTP responses, never on disk.
vi.mock("../../../../lib/meeting/session-log", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../../lib/meeting/session-log")>();
  return { ...actual, appendEvent: vi.fn(async () => {}) };
});

// Only `getBot` is faked — `RecallApiError` stays real so the route's
// `instanceof` branch is exercised against the genuine class.
vi.mock("../../../../lib/recall/client", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../../lib/recall/client")>();
  return { ...actual, getBot: vi.fn() };
});

import { getBot, RecallApiError } from "../../../../lib/recall/client";
import type { BotDetails } from "../../../../lib/recall/client";
import type { MeetingEvent } from "../../../../lib/recall/events";
import { __resetMeetingStore, dispatch, getState } from "../../../../lib/meeting/store";
import { GET } from "./route";
import { GET as GET_TRANSCRIPT } from "./transcript/route";

/** A transcript download payload in the shape Task 17 renders. */
const TRANSCRIPT_JSON = [
  {
    participant: { id: 7, name: "Ada", is_host: true },
    words: [
      {
        text: "hello",
        start_timestamp: { relative: 1 },
        end_timestamp: { relative: 2 },
      },
    ],
  },
];

function statusEvent(code: string, botId: string): MeetingEvent {
  return {
    kind: "status",
    botId,
    code,
    subCode: null,
    updatedAt: "2026-07-30T12:00:00.000Z",
  };
}

/** Seeds a known, still-live bot in the store. */
function seedLive(botId: string): void {
  dispatch(botId, statusEvent("in_call_recording", botId));
}

/** Seeds a known bot whose meeting has ended. */
function seedEnded(botId: string): void {
  seedLive(botId);
  dispatch(botId, statusEvent("done", botId));
}

function botDetails(overrides: Partial<BotDetails> = {}): BotDetails {
  return {
    id: "bot-1",
    videoUrl: null,
    transcriptUrl: null,
    raw: {},
    ...overrides,
  };
}

/** Invokes a Next dynamic route handler the way the framework does. */
function call(
  handler: (
    req: Request,
    ctx: { params: Promise<{ botId: string }> },
  ) => Promise<Response>,
  botId: string,
  path = "",
): Promise<Response> {
  const url = `http://localhost/api/bots/${encodeURIComponent(botId)}${path}`;
  return handler(new Request(url), { params: Promise.resolve({ botId }) });
}

beforeEach(() => {
  __resetMeetingStore();
  vi.mocked(getBot).mockReset();
});

afterEach(() => {
  __resetMeetingStore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GET /api/bots/:botId", () => {
  it("returns 404 for a bot the store has never seen", async () => {
    const response = await call(GET, "nope");

    expect(response.status).toBe(404);
    expect(getBot).not.toHaveBeenCalled();
  });

  it("returns the state with null media and does not call getBot while live", async () => {
    seedLive("bot-1");

    const response = await call(GET, "bot-1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      state: getState("bot-1"),
      media: { videoUrl: null, transcriptUrl: null },
    });
    expect(getBot).not.toHaveBeenCalled();
  });

  it("populates media from getBot once the meeting has ended", async () => {
    seedEnded("bot-1");
    vi.mocked(getBot).mockResolvedValue(
      botDetails({
        videoUrl: "https://media.example/video.mp4",
        transcriptUrl: "https://media.example/transcript.json",
      }),
    );

    const response = await call(GET, "bot-1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      state: getState("bot-1"),
      media: {
        videoUrl: "https://media.example/video.mp4",
        transcriptUrl: "https://media.example/transcript.json",
      },
    });
    expect(getBot).toHaveBeenCalledWith("bot-1");
  });

  it("never calls getBot for a replay id and reports null media", async () => {
    seedEnded("replay-1");

    const response = await call(GET, "replay-1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      state: getState("replay-1"),
      media: { videoUrl: null, transcriptUrl: null },
    });
    expect(getBot).not.toHaveBeenCalled();
  });

  it("degrades to null media with a logged warning when getBot fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    seedEnded("bot-1");
    vi.mocked(getBot).mockRejectedValue(
      new RecallApiError(500, "upstream boom", "get bot"),
    );

    const response = await call(GET, "bot-1");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      state: getState("bot-1"),
      media: { videoUrl: null, transcriptUrl: null },
    });
    expect(warn).toHaveBeenCalled();
  });
});

describe("GET /api/bots/:botId/transcript", () => {
  it("proxies the transcript download JSON with 200", async () => {
    seedEnded("bot-1");
    vi.mocked(getBot).mockResolvedValue(
      botDetails({ transcriptUrl: "https://media.example/transcript.json" }),
    );
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(TRANSCRIPT_JSON), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await call(GET_TRANSCRIPT, "bot-1", "/transcript");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(TRANSCRIPT_JSON);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://media.example/transcript.json",
    );
  });

  it("returns 404 when the transcript URL is not available", async () => {
    seedEnded("bot-1");
    vi.mocked(getBot).mockResolvedValue(botDetails({ transcriptUrl: null }));

    const response = await call(GET_TRANSCRIPT, "bot-1", "/transcript");

    expect(response.status).toBe(404);
  });

  it("returns 404 for an unknown bot without calling getBot", async () => {
    const response = await call(GET_TRANSCRIPT, "nope", "/transcript");

    expect(response.status).toBe(404);
    expect(getBot).not.toHaveBeenCalled();
  });

  it("returns 404 for a replay id without calling getBot", async () => {
    seedEnded("replay-1");

    const response = await call(GET_TRANSCRIPT, "replay-1", "/transcript");

    expect(response.status).toBe(404);
    expect(getBot).not.toHaveBeenCalled();
  });
});
