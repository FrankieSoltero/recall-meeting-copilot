import { describe, expect, it } from "vitest";

import { elapsedSeconds, talkShares } from "./metrics";
import { initialState } from "./types";
import type { MeetingState, Utterance } from "./types";

function utterance(
  id: number,
  name: string | null,
  start: number,
  end: number,
): Utterance {
  return {
    id: `${id}-${start}`,
    participant: { id, name, isHost: false },
    text: "hello",
    start,
    end,
  };
}

function stateWith(partial: Partial<MeetingState>): MeetingState {
  return { ...initialState, ...partial };
}

describe("elapsedSeconds", () => {
  it("is zero for an empty meeting", () => {
    expect(elapsedSeconds(initialState)).toBe(0);
  });

  it("returns the newest moment across speech, presence and chat", () => {
    const state = stateWith({
      utterances: [utterance(1, "Ada", 4, 9)],
      participants: [
        {
          participant: { id: 1, name: "Ada", isHost: false },
          events: [{ action: "join", relativeTs: 2 }],
        },
      ],
      chat: [
        {
          participant: { id: 1, name: "Ada", isHost: false },
          message: "hi",
          relativeTs: 41,
        },
      ],
    });

    expect(elapsedSeconds(state)).toBe(41);
  });

  it("reads an utterance's end, not just its start", () => {
    const state = stateWith({ utterances: [utterance(1, "Ada", 4, 30)] });

    expect(elapsedSeconds(state)).toBe(30);
  });

  it("ignores non-finite and negative timestamps from webhook data", () => {
    const state = stateWith({
      utterances: [
        utterance(1, "Ada", 5, 8),
        utterance(2, "Grace", Number.NaN, Number.POSITIVE_INFINITY),
        utterance(3, "Alan", -100, -50),
      ],
    });

    expect(elapsedSeconds(state)).toBe(8);
  });
});

describe("talkShares", () => {
  it("returns an empty list when nobody has been seen", () => {
    expect(talkShares([], {}, [])).toEqual([]);
  });

  it("computes integer percentages that sum to 100", () => {
    const rows = talkShares(
      [
        {
          participant: { id: 1, name: "Ada", isHost: false },
          events: [{ action: "join", relativeTs: 0 }],
        },
        {
          participant: { id: 2, name: "Grace", isHost: false },
          events: [{ action: "join", relativeTs: 0 }],
        },
        {
          participant: { id: 3, name: "Alan", isHost: false },
          events: [{ action: "join", relativeTs: 0 }],
        },
      ],
      { 1: 10, 2: 10, 3: 10 },
      [],
    );

    // Largest-remainder, not plain rounding: 33/33/33 would lose a percent.
    expect(rows.map((row) => row.percent).sort()).toEqual([33, 33, 34]);
    expect(rows.reduce((sum, row) => sum + row.percent, 0)).toBe(100);
  });

  it("reports all-zero shares when nobody has spoken", () => {
    const rows = talkShares(
      [
        {
          participant: { id: 1, name: "Ada", isHost: false },
          events: [{ action: "join", relativeTs: 0 }],
        },
      ],
      {},
      [],
    );

    expect(rows).toEqual([
      {
        participant: { id: 1, name: "Ada", isHost: false },
        seconds: 0,
        percent: 0,
      },
    ]);
  });

  it("keeps a speaker who has talk time but no participant record", () => {
    const rows = talkShares([], { 7: 12 }, [utterance(7, "Marcus", 0, 12)]);

    expect(rows).toHaveLength(1);
    expect(rows[0].participant.name).toBe("Marcus");
    expect(rows[0].percent).toBe(100);
  });

  it("degrades a talk-time-only speaker with no transcript to a bare id", () => {
    const rows = talkShares([], { 7: 12 }, []);

    expect(rows[0].participant).toEqual({ id: 7, name: null, isHost: false });
  });

  it("coerces missing and non-finite durations to zero", () => {
    const rows = talkShares(
      [
        {
          participant: { id: 1, name: "Ada", isHost: false },
          events: [],
        },
      ],
      { 1: Number.NaN },
      [],
    );

    expect(rows[0].seconds).toBe(0);
  });
});
