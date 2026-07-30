/**
 * Contract tests for the bundled demo session fixture.
 *
 * `fixtures/demo-session.jsonl` is the single deterministic path behind replay
 * mode: the demo must be able to run end to end with no Recall credentials and
 * no live meeting. These tests are the fixture's specification — they assert the
 * content the demo depends on (three speakers, keyword hits, a partial that
 * resolves to a final, chat, a leave, and a full status lifecycle) so an edit
 * that quietly guts the demo fails here instead of on stage.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it, vi } from "vitest";

import { DEFAULT_KEYWORDS, matchKeywords } from "../insights/keywords";
import type { MeetingEvent } from "../recall/events";
import { initialState, reduce } from "./reducer";
import type { MeetingState } from "./types";
import { readSession } from "./session-log";

/** Resolved from this file, so the suite is independent of the working dir. */
const FIXTURE_PATH = fileURLToPath(
  new URL("../../../fixtures/demo-session.jsonl", import.meta.url),
);

/** The bot status lifecycle the replay UI walks through. */
const EXPECTED_STATUS_CODES = [
  "joining_call",
  "in_call_recording",
  "call_ended",
  "done",
];

let events: MeetingEvent[];
let rawLines: string[];
let state: MeetingState;

beforeAll(async () => {
  const raw = await readFile(FIXTURE_PATH, "utf8");
  rawLines = raw.split(/\r?\n/).filter((line) => line.trim().length > 0);
  events = await readSession(FIXTURE_PATH);
  state = events.reduce(reduce, initialState);
});

describe("demo session fixture", () => {
  it("parses every line into 35-50 events, skipping none", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const parsed = await readSession(FIXTURE_PATH);

    expect(warn).not.toHaveBeenCalled();
    expect(parsed).toHaveLength(rawLines.length);
    expect(parsed.length).toBeGreaterThanOrEqual(35);
    expect(parsed.length).toBeLessThanOrEqual(50);
    warn.mockRestore();
  });

  it("reduces without throwing to an ended meeting", () => {
    expect(() => events.reduce(reduce, initialState)).not.toThrow();
    expect(state.ended).toBe(true);
  });

  it("has exactly three participants, at least two of whom speak", () => {
    expect(state.participants).toHaveLength(3);

    const speaking = Object.values(state.talkTimeSeconds).filter(
      (seconds) => seconds > 0,
    );

    expect(speaking.length).toBeGreaterThanOrEqual(2);
  });

  it("hits at least two distinct default keywords across its utterances", () => {
    const hits = new Set(
      state.utterances.flatMap((utterance) =>
        matchKeywords(utterance.text, DEFAULT_KEYWORDS),
      ),
    );

    expect(hits.size).toBeGreaterThanOrEqual(2);
  });

  it("contains a partial transcript immediately resolved by its final", () => {
    const resolved = events.filter((event, index) => {
      const next = events[index + 1];
      if (event.kind !== "transcript" || event.final) return false;
      if (next?.kind !== "transcript" || !next.final) return false;
      if (next.participant.id !== event.participant.id) return false;
      // Same utterance: the reducer keys on participant id + first word start,
      // and the final text extends the partial rather than replacing it.
      if (next.words[0]?.start !== event.words[0]?.start) return false;

      const partialText = event.words.map((word) => word.text).join(" ");
      const finalText = next.words.map((word) => word.text).join(" ");
      return finalText.startsWith(partialText);
    });

    expect(resolved.length).toBeGreaterThanOrEqual(1);
  });

  it("contains at least one chat message", () => {
    expect(state.chat.length).toBeGreaterThanOrEqual(1);
    expect(state.chat[0].message).not.toBe("");
  });

  it("contains at least one leave event", () => {
    const leaves = state.participants.flatMap((activity) =>
      activity.events.filter((entry) => entry.action === "leave"),
    );

    expect(leaves.length).toBeGreaterThanOrEqual(1);
  });

  it("walks the bot status lifecycle in order", () => {
    const codes = state.statuses.map((status) => status.code);

    for (const code of EXPECTED_STATUS_CODES) {
      expect(codes).toContain(code);
    }
    expect(codes.filter((code) => EXPECTED_STATUS_CODES.includes(code))).toEqual(
      EXPECTED_STATUS_CODES,
    );
  });
});
