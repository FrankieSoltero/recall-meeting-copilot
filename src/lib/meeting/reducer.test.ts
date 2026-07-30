import { describe, expect, it } from "vitest";

import type { MeetingEvent, Participant, Word } from "../recall/events";
import { initialState, reduce } from "./reducer";
import type { MeetingState } from "./types";

const BOT_ID = "bot_123";

const alice: Participant = { id: 1, name: "Alice", isHost: true };
const bob: Participant = { id: 2, name: "Bob", isHost: false };

function word(text: string, start: number, end: number | null): Word {
  return { text, start, end };
}

function transcript(
  participant: Participant,
  words: Word[],
  final = true,
): MeetingEvent {
  return { kind: "transcript", botId: BOT_ID, final, participant, words };
}

function participantEvent(
  action: "join" | "leave" | "chat",
  participant: Participant,
  relativeTs: number,
  message: string | null = null,
): MeetingEvent {
  return {
    kind: "participant",
    botId: BOT_ID,
    action,
    participant,
    relativeTs,
    message,
  };
}

function status(
  code: string,
  subCode: string | null = null,
  updatedAt = "2026-07-30T12:00:00.000Z",
): MeetingEvent {
  return { kind: "status", botId: BOT_ID, code, subCode, updatedAt };
}

/** Deep-freezes a state so any mutation attempt throws in strict mode. */
function freezeState(state: MeetingState): MeetingState {
  Object.freeze(state.statuses);
  Object.freeze(state.utterances);
  state.utterances.forEach((utterance) => Object.freeze(utterance));
  Object.freeze(state.participants);
  state.participants.forEach((activity) => {
    Object.freeze(activity);
    Object.freeze(activity.events);
  });
  Object.freeze(state.chat);
  Object.freeze(state.talkTimeSeconds);
  if (state.partial) Object.freeze(state.partial);
  return Object.freeze(state);
}

/** Reduces a list of events over `initialState`. */
function reduceAll(events: MeetingEvent[]): MeetingState {
  return events.reduce(reduce, initialState);
}

describe("initialState", () => {
  it("is an empty meeting", () => {
    expect(initialState).toEqual({
      botId: null,
      statuses: [],
      utterances: [],
      partial: null,
      participants: [],
      chat: [],
      talkTimeSeconds: {},
      ended: false,
    });
  });
});

describe("reduce — final transcript", () => {
  it("appends the utterance, clears the partial and accrues talk time", () => {
    const state = reduceAll([
      transcript(alice, [word("hello", 1, 2)], false),
      transcript(alice, [word("hello", 1, 2), word("there", 2, 4)]),
    ]);

    expect(state.utterances).toEqual([
      {
        id: "1-1",
        participant: alice,
        text: "hello there",
        start: 1,
        end: 4,
      },
    ]);
    expect(state.partial).toBeNull();
    expect(state.talkTimeSeconds).toEqual({ 1: 3 });
  });

  it("accrues talk time per participant across utterances", () => {
    const state = reduceAll([
      transcript(alice, [word("one", 1, 4)]),
      transcript(bob, [word("two", 5, 6)]),
      transcript(alice, [word("three", 10, 11.5)]),
    ]);

    expect(state.utterances.map((u) => u.id)).toEqual(["1-1", "2-5", "1-10"]);
    expect(state.talkTimeSeconds).toEqual({ 1: 4.5, 2: 1 });
  });

  it("joins word texts with single spaces", () => {
    const state = reduce(
      initialState,
      transcript(alice, [word("a", 0, 1), word("b", 1, 2), word("c", 2, 3)]),
    );

    expect(state.utterances[0].text).toBe("a b c");
  });
});

describe("reduce — duplicate final transcript", () => {
  it("drops a redelivered utterance with the same id", () => {
    const duplicate = transcript(alice, [word("hello", 1, 2)]);
    const once = reduce(initialState, duplicate);
    const twice = reduce(once, duplicate);

    expect(twice.utterances).toEqual(once.utterances);
    expect(twice.talkTimeSeconds).toEqual({ 1: 1 });
  });

  it("drops a redelivery even when the word list differs", () => {
    const first = transcript(alice, [word("hello", 1, 2)]);
    const redelivered = transcript(alice, [word("hello", 1, 2), word("!", 2, 9)]);
    const state = reduce(reduce(initialState, first), redelivered);

    expect(state.utterances).toHaveLength(1);
    expect(state.utterances[0].end).toBe(2);
    expect(state.talkTimeSeconds).toEqual({ 1: 1 });
  });
});

describe("reduce — partial transcript", () => {
  it("sets the partial slot without touching utterances or talk time", () => {
    const state = reduce(
      initialState,
      transcript(alice, [word("hel", 0, 1), word("lo", 1, null)], false),
    );

    expect(state.partial).toEqual({ participant: alice, text: "hel lo" });
    expect(state.utterances).toEqual([]);
    expect(state.talkTimeSeconds).toEqual({});
  });

  it("is last-writer-wins across speakers", () => {
    const state = reduceAll([
      transcript(alice, [word("mine", 1, null)], false),
      transcript(bob, [word("yours", 2, null)], false),
    ]);

    expect(state.partial).toEqual({ participant: bob, text: "yours" });
  });
});

describe("reduce — word with null end", () => {
  it("falls back to the last word's start for the utterance end", () => {
    const state = reduce(
      initialState,
      transcript(alice, [word("a", 1, 2), word("b", 3.5, null)]),
    );

    expect(state.utterances[0].end).toBe(3.5);
    expect(state.talkTimeSeconds).toEqual({ 1: 2.5 });
  });
});

describe("reduce — participant join", () => {
  it("records the join under the participant", () => {
    const state = reduce(initialState, participantEvent("join", alice, 0.5));

    expect(state.participants).toEqual([
      { participant: alice, events: [{ action: "join", relativeTs: 0.5 }] },
    ]);
  });

  it("appends a second join for the same id without duplicating the entry", () => {
    const state = reduceAll([
      participantEvent("join", alice, 0.5),
      participantEvent("join", alice, 9),
    ]);

    expect(state.participants).toHaveLength(1);
    expect(state.participants[0].events).toEqual([
      { action: "join", relativeTs: 0.5 },
      { action: "join", relativeTs: 9 },
    ]);
  });

  it("keeps a separate entry per participant id", () => {
    const state = reduceAll([
      participantEvent("join", alice, 0.5),
      participantEvent("join", bob, 1),
    ]);

    expect(state.participants.map((p) => p.participant.id)).toEqual([1, 2]);
  });
});

describe("reduce — participant leave", () => {
  it("appends a leave event to the existing entry", () => {
    const state = reduceAll([
      participantEvent("join", alice, 0.5),
      participantEvent("leave", alice, 12),
    ]);

    expect(state.participants).toEqual([
      {
        participant: alice,
        events: [
          { action: "join", relativeTs: 0.5 },
          { action: "leave", relativeTs: 12 },
        ],
      },
    ]);
  });

  it("records a leave with no preceding join", () => {
    const state = reduce(initialState, participantEvent("leave", bob, 3));

    expect(state.participants).toEqual([
      { participant: bob, events: [{ action: "leave", relativeTs: 3 }] },
    ]);
  });
});

describe("reduce — chat", () => {
  it("appends the chat message", () => {
    const state = reduce(
      initialState,
      participantEvent("chat", bob, 7, "hi all"),
    );

    expect(state.chat).toEqual([
      { participant: bob, message: "hi all", relativeTs: 7 },
    ]);
    expect(state.participants).toEqual([]);
  });

  it("stores an empty string when the chat text is missing", () => {
    const state = reduce(initialState, participantEvent("chat", bob, 7, null));

    expect(state.chat).toEqual([
      { participant: bob, message: "", relativeTs: 7 },
    ]);
  });
});

describe("reduce — status", () => {
  it("appends the status entry and adopts the bot id when unset", () => {
    const state = reduce(
      initialState,
      status("in_call_recording", null, "2026-07-30T12:00:01.000Z"),
    );

    expect(state.statuses).toEqual([
      {
        code: "in_call_recording",
        subCode: null,
        updatedAt: "2026-07-30T12:00:01.000Z",
      },
    ]);
    expect(state.botId).toBe(BOT_ID);
    expect(state.ended).toBe(false);
  });

  it("keeps the first bot id and appends further statuses in order", () => {
    const first = reduce(initialState, status("joining_call"));
    const second = reduce(first, {
      kind: "status",
      botId: "bot_other",
      code: "in_call_not_recording",
      subCode: "waiting_room",
      updatedAt: "2026-07-30T12:00:02.000Z",
    });

    expect(second.botId).toBe(BOT_ID);
    expect(second.statuses.map((s) => s.code)).toEqual([
      "joining_call",
      "in_call_not_recording",
    ]);
    expect(second.statuses[1].subCode).toBe("waiting_room");
  });
});

describe("reduce — status ordering", () => {
  it("orders out-of-order arrivals by updatedAt ascending", () => {
    // Observed live: Recall delivered `in_waiting_room` before `joining_call`
    // even though `joining_call` happened first.
    const state = reduceAll([
      status("in_waiting_room", null, "2026-07-30T02:14:42.000Z"),
      status("joining_call", null, "2026-07-30T02:14:40.000Z"),
    ]);

    expect(state.statuses.map((s) => s.code)).toEqual([
      "joining_call",
      "in_waiting_room",
    ]);
    expect(state.statuses.map((s) => s.updatedAt)).toEqual([
      "2026-07-30T02:14:40.000Z",
      "2026-07-30T02:14:42.000Z",
    ]);
  });

  it("sorts an arbitrarily shuffled burst of arrivals", () => {
    const state = reduceAll([
      status("in_call_not_recording", null, "2026-07-30T02:14:45.000Z"),
      status("in_waiting_room", null, "2026-07-30T02:14:42.000Z"),
      status("in_call_recording", null, "2026-07-30T02:14:50.000Z"),
      status("joining_call", null, "2026-07-30T02:14:40.000Z"),
    ]);

    expect(state.statuses.map((s) => s.code)).toEqual([
      "joining_call",
      "in_waiting_room",
      "in_call_not_recording",
      "in_call_recording",
    ]);
  });

  it("keeps arrival order for entries sharing an updatedAt (stable)", () => {
    const sameTs = "2026-07-30T02:14:42.000Z";
    const state = reduceAll([
      status("joining_call", "a", sameTs),
      status("in_waiting_room", "b", sameTs),
      status("in_call_not_recording", "c", sameTs),
    ]);

    expect(state.statuses.map((s) => s.subCode)).toEqual(["a", "b", "c"]);
  });

  it("inserts an earlier arrival before an equal-timestamp run, after older entries", () => {
    const sameTs = "2026-07-30T02:14:45.000Z";
    const state = reduceAll([
      status("first", null, "2026-07-30T02:14:40.000Z"),
      status("tied_a", null, sameTs),
      status("tied_b", null, sameTs),
      status("late_arrival", null, "2026-07-30T02:14:42.000Z"),
    ]);

    expect(state.statuses.map((s) => s.code)).toEqual([
      "first",
      "late_arrival",
      "tied_a",
      "tied_b",
    ]);
  });
});

describe("reduce — ended", () => {
  it.each(["done", "fatal", "call_ended"])(
    "marks the meeting ended on status %s",
    (code) => {
      expect(reduce(initialState, status(code)).ended).toBe(true);
    },
  );

  it("stays ended once a terminal status has arrived", () => {
    const ended = reduce(initialState, status("done"));

    expect(reduce(ended, transcript(alice, [word("late", 1, 2)])).ended).toBe(
      true,
    );
  });

  it("stays ended when an earlier status arrives after done, and still sorts", () => {
    const ended = reduce(
      initialState,
      status("done", null, "2026-07-30T02:20:00.000Z"),
    );
    const withLate = reduce(
      ended,
      status("in_call_recording", null, "2026-07-30T02:15:00.000Z"),
    );

    expect(withLate.ended).toBe(true);
    expect(withLate.statuses.map((s) => s.code)).toEqual([
      "in_call_recording",
      "done",
    ]);
  });
});

describe("reduce — purity", () => {
  const events: MeetingEvent[] = [
    transcript(alice, [word("hello", 1, 2)]),
    transcript(alice, [word("open", 3, null)], false),
    transcript(alice, [word("hello", 1, 2)]),
    participantEvent("join", alice, 0),
    participantEvent("leave", alice, 5),
    participantEvent("chat", bob, 6, "hi"),
    status("in_call_recording"),
    status("done"),
  ];

  it.each(events.map((event) => [`${event.kind}:${describeEvent(event)}`, event] as const))(
    "does not mutate a frozen input state (%s)",
    (_label, event) => {
      const seeded = freezeState(
        reduceAll([
          transcript(alice, [word("hello", 1, 2)]),
          participantEvent("join", alice, 0),
          status("joining_call"),
        ]),
      );
      const snapshot = structuredClone(seeded);

      expect(() => reduce(seeded, event)).not.toThrow();
      expect(seeded).toEqual(snapshot);
    },
  );

  it("returns the state unchanged for an unrecognized event kind", () => {
    // Reachable via `POST /api/replay` on a hand-authored session file: an
    // object that parses as JSON but carries a `kind` outside the union. The
    // reducer must never fall off the end of the switch and return `undefined`,
    // which would poison every subsequent fold.
    const seeded = reduce(initialState, participantEvent("join", alice, 0));
    const bogus = { kind: "not_a_real_kind", botId: BOT_ID } as unknown as MeetingEvent;

    const after = reduce(seeded, bogus);

    expect(after).toBe(seeded);
  });

  it("does not share mutable sub-objects with the previous state", () => {
    const before = reduce(initialState, participantEvent("join", alice, 0));
    const after = reduce(before, participantEvent("leave", alice, 1));

    expect(after.participants).not.toBe(before.participants);
    expect(after.participants[0].events).not.toBe(before.participants[0].events);
    expect(before.participants[0].events).toHaveLength(1);
  });
});

function describeEvent(event: MeetingEvent): string {
  if (event.kind === "status") return event.code;
  if (event.kind === "participant") return event.action;
  return event.final ? "final" : "partial";
}
