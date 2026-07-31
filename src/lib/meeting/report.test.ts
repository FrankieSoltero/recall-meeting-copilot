import { describe, expect, it } from "vitest";

import { buildMeetingReport } from "./report";
import { initialState } from "./types";
import type { MeetingState, Utterance } from "./types";

const ADA = { id: 1, name: "Ada", isHost: true };
const GRACE = { id: 2, name: "Grace", isHost: false };

function said(
  participant: { id: number; name: string | null; isHost: boolean | null },
  text: string,
  start: number,
  end: number,
): Utterance {
  return {
    id: `${participant.id}-${start}`,
    participant,
    text,
    start,
    end,
  };
}

function stateWith(partial: Partial<MeetingState>): MeetingState {
  return { ...initialState, ...partial };
}

/** A small but complete meeting: two speakers, a chat line, two statuses. */
function sampleState(): MeetingState {
  return stateWith({
    botId: "bot_abc",
    statuses: [
      { code: "joining_call", subCode: null, updatedAt: "2026-07-31T18:04:00Z" },
      { code: "done", subCode: null, updatedAt: "2026-07-31T18:12:30Z" },
    ],
    ended: true,
    utterances: [
      said(ADA, "welcome everyone", 0, 6),
      said(GRACE, "the pricing is a blocker for us", 30, 34),
      said(ADA, "noted as an action item", 40, 44),
    ],
    participants: [
      { participant: ADA, events: [{ action: "join", relativeTs: 0 }] },
      { participant: GRACE, events: [{ action: "join", relativeTs: 2 }] },
    ],
    chat: [{ participant: GRACE, message: "sharing the deck", relativeTs: 35 }],
    talkTimeSeconds: { 1: 10, 2: 4 },
  });
}

const KEYWORDS = ["pricing", "blocker", "action item"];

describe("buildMeetingReport", () => {
  it("carries the header facts: bot, date, wall clock, duration, counts", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);

    expect(report.botId).toBe("bot_abc");
    expect(report.date).toBe("2026-07-31");
    expect(report.startedAt).toBe("2026-07-31T18:04:00Z");
    expect(report.endedAt).toBe("2026-07-31T18:12:30Z");
    expect(report.ended).toBe(true);
    // Newest moment across the streams — the chat line at 0:35 loses to the
    // last utterance's end at 0:44.
    expect(report.durationSeconds).toBe(44);
    expect(report.participantCount).toBe(2);
    expect(report.utteranceCount).toBe(3);
  });

  it("leaves the wall clock null until a status has arrived", () => {
    const report = buildMeetingReport(
      stateWith({ utterances: [said(ADA, "hello", 0, 2)] }),
      KEYWORDS,
    );

    expect(report.date).toBeNull();
    expect(report.startedAt).toBeNull();
    expect(report.endedAt).toBeNull();
    expect(report.botId).toBe("unknown");
  });

  it("reports no end time while the meeting is still running", () => {
    const state = stateWith({
      statuses: [
        {
          code: "in_call_recording",
          subCode: null,
          updatedAt: "2026-07-31T18:04:00Z",
        },
      ],
      ended: false,
    });

    const report = buildMeetingReport(state, KEYWORDS);

    expect(report.startedAt).toBe("2026-07-31T18:04:00Z");
    expect(report.endedAt).toBeNull();
    expect(report.ended).toBe(false);
  });

  it("embeds the keyword list it categorised with", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);

    expect(report.keywords).toEqual(KEYWORDS);
  });

  it("copies the keyword list rather than aliasing the caller's array", () => {
    const keywords = ["pricing"];
    const report = buildMeetingReport(sampleState(), keywords);

    keywords.push("mutated");

    expect(report.keywords).toEqual(["pricing"]);
  });

  it("reports speaker stats loudest first, with shares summing to 100", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);

    expect(report.speakers.map((speaker) => speaker.name)).toEqual([
      "Ada",
      "Grace",
    ]);

    const [ada, grace] = report.speakers;

    expect(ada).toMatchObject({
      participantId: 1,
      utteranceCount: 2,
      talkTimeSeconds: 10,
    });
    expect(grace).toMatchObject({
      participantId: 2,
      utteranceCount: 1,
      talkTimeSeconds: 4,
    });
    expect(ada.sharePercent + grace.sharePercent).toBe(100);
  });

  it("names a participant with no name as Speaker <id>", () => {
    const nameless = { id: 9, name: null, isHost: false };
    const state = stateWith({
      utterances: [said(nameless, "hello", 0, 3)],
      talkTimeSeconds: { 9: 3 },
    });

    expect(buildMeetingReport(state, KEYWORDS).speakers[0].name).toBe(
      "Speaker 9",
    );
  });

  it("keeps a silent participant at a zero share", () => {
    const state = stateWith({
      participants: [
        { participant: ADA, events: [{ action: "join", relativeTs: 0 }] },
        { participant: GRACE, events: [{ action: "join", relativeTs: 0 }] },
      ],
      utterances: [said(ADA, "just me talking", 0, 10)],
      talkTimeSeconds: { 1: 10 },
    });

    const report = buildMeetingReport(state, KEYWORDS);
    const grace = report.speakers.find((speaker) => speaker.name === "Grace");

    expect(grace).toMatchObject({ sharePercent: 0, utteranceCount: 0 });
    expect(report.participantCount).toBe(2);
  });

  it("groups keyword hits by term with speaker and timecode", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);

    expect(report.keywordGroups.map((group) => group.keyword)).toEqual([
      "pricing",
      "blocker",
      "action item",
    ]);

    const pricing = report.keywordGroups[0];

    expect(pricing.hits).toHaveLength(1);
    expect(pricing.hits[0]).toMatchObject({
      speaker: "Grace",
      timecode: "0:30",
      text: "the pricing is a blocker for us",
    });
  });

  it("lists an utterance under every term it matched", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);
    const blocker = report.keywordGroups.find(
      (group) => group.keyword === "blocker",
    );

    expect(blocker?.hits[0].text).toBe("the pricing is a blocker for us");
    // Same line, two terms — so the total hit count is 3, not 2.
    expect(report.flagCount).toBe(3);
  });

  it("omits terms that matched nothing", () => {
    const report = buildMeetingReport(sampleState(), [
      "pricing",
      "never mentioned",
    ]);

    expect(report.keywordGroups.map((group) => group.keyword)).toEqual([
      "pricing",
    ]);
  });

  it("marks flagged transcript lines and leaves the rest unflagged", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);

    expect(report.transcript.map((line) => line.keywords)).toEqual([
      [],
      ["pricing", "blocker"],
      ["action item"],
    ]);
  });

  it("renders transcript timecodes as m:ss, floored like the screen", () => {
    const state = stateWith({ utterances: [said(ADA, "hi", 32.6, 40)] });

    expect(buildMeetingReport(state, KEYWORDS).transcript[0].timecode).toBe(
      "0:32",
    );
  });

  it("orders the transcript by timestamp", () => {
    const state = stateWith({
      utterances: [
        said(ADA, "second", 60, 62),
        said(GRACE, "first", 10, 12),
      ],
    });

    expect(
      buildMeetingReport(state, KEYWORDS).transcript.map((line) => line.text),
    ).toEqual(["first", "second"]);
  });

  it("includes the chat log with speakers and timecodes", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);

    expect(report.chat).toEqual([
      {
        participantId: 2,
        speaker: "Grace",
        message: "sharing the deck",
        relativeTs: 35,
        timecode: "0:35",
      },
    ]);
  });

  it("excludes an in-flight partial but reports that one was open", () => {
    const state = stateWith({
      ...sampleState(),
      partial: { participant: ADA, text: "and one more thing" },
    });

    const report = buildMeetingReport(state, KEYWORDS);

    expect(report.partialInFlight).toBe(true);
    expect(
      report.transcript.some((line) =>
        line.text.includes("and one more thing"),
      ),
    ).toBe(false);
  });

  it("reports no partial when none is open", () => {
    expect(buildMeetingReport(sampleState(), KEYWORDS).partialInFlight).toBe(
      false,
    );
  });

  it("produces a valid report for an empty meeting", () => {
    const report = buildMeetingReport(initialState, KEYWORDS);

    expect(report).toMatchObject({
      botId: "unknown",
      date: null,
      durationSeconds: 0,
      participantCount: 0,
      utteranceCount: 0,
      flagCount: 0,
      ended: false,
      partialInFlight: false,
    });
    expect(report.speakers).toEqual([]);
    expect(report.keywordGroups).toEqual([]);
    expect(report.chat).toEqual([]);
    expect(report.transcript).toEqual([]);
  });

  it("does not mutate the state it reads", () => {
    const state = sampleState();
    const snapshot = JSON.parse(JSON.stringify(state));

    buildMeetingReport(state, KEYWORDS);

    expect(state).toEqual(snapshot);
  });

  it("survives an empty keyword list", () => {
    const report = buildMeetingReport(sampleState(), []);

    expect(report.keywordGroups).toEqual([]);
    expect(report.flagCount).toBe(0);
    expect(report.transcript).toHaveLength(3);
  });

  it("round-trips through JSON unchanged", () => {
    const report = buildMeetingReport(sampleState(), KEYWORDS);

    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
});
