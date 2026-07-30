// @vitest-environment jsdom

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MeetingState, Utterance } from "../lib/meeting/types";
import { initialState } from "../lib/meeting/types";
import { PostCallPanel } from "./PostCallPanel";

const ADA = { id: 1, name: "Ada", isHost: true };
const GRACE = { id: 2, name: "Grace", isHost: false };

const VIDEO_URL = "https://media.example.com/recording.mp4";
const TRANSCRIPT_URL = "https://media.example.com/transcript.json";

function utterance(
  participant: Utterance["participant"],
  text: string,
  start: number,
  end: number,
): Utterance {
  return { id: `${participant.id}-${start}`, participant, text, start, end };
}

/** An ended meeting with two speakers: Ada twice, then Grace once. */
function endedState(): MeetingState {
  return {
    ...initialState,
    ended: true,
    utterances: [
      utterance(ADA, "hello everyone", 0, 4),
      utterance(ADA, "let us begin", 5, 9),
      utterance(GRACE, "sounds good", 10, 15),
    ],
    talkTimeSeconds: { 1: 12.4, 2: 5 },
  };
}

/**
 * The proposed post-call transcript download shape, with unknown extra fields
 * mixed in — the panel must tolerate them rather than reject the payload.
 *
 * The wording deliberately differs from the in-memory utterances above, so the
 * assertions can tell the downloaded transcript apart from the fallback one.
 */
const TRANSCRIPT_DOWNLOAD = [
  {
    participant: { id: 1, name: "Ada", extra_field: "ignored" },
    words: [
      {
        text: "downloaded",
        start_timestamp: { relative: 0, absolute: "2026-07-30T10:00:00Z" },
        end_timestamp: { relative: 1 },
      },
      {
        text: "opening",
        start_timestamp: { relative: 1 },
        end_timestamp: { relative: 4 },
      },
    ],
  },
  {
    participant: { id: 2, name: "Grace" },
    words: [
      {
        text: "downloaded",
        start_timestamp: { relative: 10 },
        end_timestamp: { relative: 12 },
      },
      {
        text: "reply",
        start_timestamp: { relative: 12 },
        end_timestamp: { relative: 15 },
      },
    ],
    unknown_block_field: 42,
  },
];

function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => payload,
  } as unknown as Response;
}

function isMediaCall(call: unknown[]): boolean {
  return !String(call[0]).endsWith("/transcript");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("PostCallPanel", () => {
  it("renders the recording, per-speaker stats and the fetched transcript", async () => {
    const fetchMock = vi.fn(async (input: unknown) =>
      String(input).endsWith("/transcript")
        ? jsonResponse(TRANSCRIPT_DOWNLOAD)
        : jsonResponse({
            state: {},
            media: { videoUrl: VIDEO_URL, transcriptUrl: TRANSCRIPT_URL },
          }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<PostCallPanel state={endedState()} botId="bot-abc" />);

    const video = await screen.findByTestId("recording-video");
    expect(video.tagName).toBe("VIDEO");
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.getAttribute("src")).toBe(VIDEO_URL);

    // Both endpoints were asked, exactly as the HTTP contract specifies.
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toContain("/api/bots/bot-abc");
    expect(urls).toContain("/api/bots/bot-abc/transcript");

    // Per-speaker stats, loudest first.
    const stats = screen.getAllByTestId("speaker-stat");
    expect(stats).toHaveLength(2);
    expect(stats[0].getAttribute("data-participant-id")).toBe("1");
    expect(stats[0].getAttribute("data-utterance-count")).toBe("2");
    expect(stats[0].getAttribute("data-talk-seconds")).toBe("12.4");
    expect(stats[0].textContent).toContain("Ada");
    expect(stats[1].getAttribute("data-participant-id")).toBe("2");
    expect(stats[1].getAttribute("data-utterance-count")).toBe("1");
    expect(stats[1].getAttribute("data-talk-seconds")).toBe("5");
    expect(stats[1].textContent).toContain("Grace");

    // Transcript from the download (not the in-memory fallback), grouped by
    // speaker.
    // Wait on the downloaded wording specifically: the in-memory fallback
    // renders `transcript-group` elements immediately, so waiting on the
    // test id alone would race the download.
    await screen.findByText(/downloaded opening/);

    const groups = screen.getAllByTestId("transcript-group");
    expect(groups).toHaveLength(2);
    expect(groups[0].getAttribute("data-speaker")).toBe("Ada");
    expect(groups[0].textContent).toContain("downloaded opening");
    expect(groups[1].getAttribute("data-speaker")).toBe("Grace");
    expect(groups[1].textContent).toContain("downloaded reply");
    expect(document.body.textContent).not.toContain("let us begin");

    expect(screen.queryByTestId("media-processing")).toBeNull();
  });

  it("polls the media endpoint every 10s, gives up after 30 attempts, and refreshes on demand", async () => {
    vi.useFakeTimers();

    const fetchMock = vi.fn(async () =>
      jsonResponse({ state: {}, media: { videoUrl: null, transcriptUrl: null } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const flush = async (ms: number) => {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    };

    render(<PostCallPanel state={endedState()} botId="bot-abc" />);
    await flush(0);

    // Mount fetch is attempt 1; no recording yet.
    expect(fetchMock.mock.calls.filter(isMediaCall)).toHaveLength(1);
    expect(screen.getByTestId("media-processing")).toBeTruthy();
    expect(screen.queryByTestId("recording-video")).toBeNull();

    // Nothing fires early…
    await flush(9_000);
    expect(fetchMock.mock.calls.filter(isMediaCall)).toHaveLength(1);

    // …one re-fetch per 10s interval.
    await flush(1_000);
    expect(fetchMock.mock.calls.filter(isMediaCall)).toHaveLength(2);
    await flush(10_000);
    expect(fetchMock.mock.calls.filter(isMediaCall)).toHaveLength(3);

    // Run well past the cap: attempts stop at 30 in total.
    await flush(10_000 * 60);
    expect(fetchMock.mock.calls.filter(isMediaCall)).toHaveLength(30);

    // The manual escape hatch still works after the poller has given up.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Refresh media" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchMock.mock.calls.filter(isMediaCall)).toHaveLength(31);
  });

  it("renders a replay session from in-memory state without any media fetch", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    render(<PostCallPanel state={endedState()} botId="replay-1" />);

    expect(screen.getByTestId("replay-note").textContent).toContain(
      "replay session — no media",
    );
    expect(screen.queryByTestId("recording-video")).toBeNull();

    const stats = screen.getAllByTestId("speaker-stat");
    expect(stats).toHaveLength(2);
    expect(stats[0].getAttribute("data-participant-id")).toBe("1");
    expect(stats[0].getAttribute("data-utterance-count")).toBe("2");

    const groups = screen.getAllByTestId("transcript-group");
    expect(groups).toHaveLength(2);
    expect(groups[0].getAttribute("data-speaker")).toBe("Ada");
    expect(groups[0].textContent).toContain("hello everyone");
    expect(groups[0].textContent).toContain("let us begin");
    expect(groups[1].getAttribute("data-speaker")).toBe("Grace");
    expect(groups[1].textContent).toContain("sounds good");

    // Let any (wrongly) scheduled effect settle before asserting on fetch.
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("floors a transcript timecode but rounds a talk-time total", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    // 32.6s means two different things in this panel, and the two must render
    // differently: the utterance *started* at 0:32 (a moment — floored, and
    // identical to what the live transcript shows), while the speaker
    // accumulated 0:33 of speech (a quantity — rounded). A single local helper
    // used to serve both call sites, which made one of them lie.
    render(
      <PostCallPanel
        state={{
          ...initialState,
          ended: true,
          utterances: [utterance(ADA, "fractional timing", 32.6, 40)],
          talkTimeSeconds: { 1: 32.6 },
        }}
        botId="replay-2"
      />,
    );

    expect(screen.getByTestId("transcript-group").textContent).toContain(
      "0:32",
    );
    expect(screen.getByTestId("speaker-stat").textContent).toContain("0:33");

    await act(async () => {
      await Promise.resolve();
    });
  });
});
