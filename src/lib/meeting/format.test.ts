import { describe, expect, it } from "vitest";

import type { Participant } from "../recall/events";

import { formatDuration, formatTimestamp, speakerName } from "./format";

describe("formatTimestamp", () => {
  it("renders zero as 0:00", () => {
    expect(formatTimestamp(0)).toBe("0:00");
  });

  it("zero-pads single-digit seconds", () => {
    expect(formatTimestamp(7)).toBe("0:07");
  });

  it("splits minutes and seconds", () => {
    expect(formatTimestamp(65)).toBe("1:05");
  });

  it("renders the last second before an hour", () => {
    expect(formatTimestamp(3599)).toBe("59:59");
  });

  it("does not wrap minutes at 60", () => {
    // A 75-minute meeting reads `75:04`, not `15:04` — the timeline is
    // elapsed-from-start, never a wall clock.
    expect(formatTimestamp(3600)).toBe("60:00");
    expect(formatTimestamp(4504)).toBe("75:04");
  });

  it("floors fractional seconds rather than rounding them", () => {
    // The load-bearing case: 32.6s is the moment an utterance *started*, so it
    // renders 0:32 everywhere. Rounding would render 0:33 in some panes.
    expect(formatTimestamp(32.6)).toBe("0:32");
    expect(formatTimestamp(32.4)).toBe("0:32");
    expect(formatTimestamp(59.9)).toBe("0:59");
  });

  it("clamps negative input to 0:00", () => {
    expect(formatTimestamp(-1)).toBe("0:00");
    expect(formatTimestamp(-90)).toBe("0:00");
  });

  it("treats non-finite input as 0:00", () => {
    expect(formatTimestamp(Number.NaN)).toBe("0:00");
    expect(formatTimestamp(Number.POSITIVE_INFINITY)).toBe("0:00");
    expect(formatTimestamp(Number.NEGATIVE_INFINITY)).toBe("0:00");
  });
});

describe("formatDuration", () => {
  it("shares the m:ss shape with formatTimestamp", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(7)).toBe("0:07");
    expect(formatDuration(65)).toBe("1:05");
  });

  it("rounds to the nearest second instead of flooring", () => {
    // The deliberate divergence from formatTimestamp: a 32.6s *total* is
    // honestly reported as 33 seconds of talk time.
    expect(formatDuration(32.6)).toBe("0:33");
    expect(formatDuration(32.4)).toBe("0:32");
    expect(formatDuration(59.6)).toBe("1:00");
  });

  it("does not wrap minutes at 60", () => {
    expect(formatDuration(3600)).toBe("60:00");
  });

  it("clamps negative input to 0:00", () => {
    expect(formatDuration(-1)).toBe("0:00");
  });

  it("treats non-finite input as 0:00", () => {
    expect(formatDuration(Number.NaN)).toBe("0:00");
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe("0:00");
  });
});

describe("speakerName", () => {
  it("returns the participant name", () => {
    expect(speakerName({ id: 1, name: "Ada Lovelace" })).toBe("Ada Lovelace");
  });

  it("falls back to the participant id when the name is null", () => {
    // Recall genuinely sends `name: null` (dial-in callers, bots, participants
    // seen before the roster synced). The id is the only identity we have, so
    // it is what the label carries — a shared "Unknown speaker" would merge
    // distinct people into one apparent speaker.
    expect(speakerName({ id: 42, name: null })).toBe("Speaker 42");
  });

  it("falls back when the name is empty", () => {
    expect(speakerName({ id: 7, name: "" })).toBe("Speaker 7");
  });

  it("falls back when the name is whitespace only", () => {
    expect(speakerName({ id: 3, name: "   " })).toBe("Speaker 3");
  });

  it("keeps two nameless participants distinguishable", () => {
    // The load-bearing property: nameless is common, and two nameless
    // participants must never collapse into the same on-screen identity.
    expect(speakerName({ id: 1, name: null })).not.toBe(
      speakerName({ id: 2, name: null }),
    );
  });

  it("trims surrounding whitespace off a real name", () => {
    expect(speakerName({ id: 9, name: "  Grace Hopper  " })).toBe(
      "Grace Hopper",
    );
  });

  it("accepts a full Participant, not just a bare name holder", () => {
    // The real call sites pass a `Participant`; the parameter is structurally
    // typed so it stays usable from anything carrying a `name`.
    const participant: Participant = { id: 42, name: "Alan Turing", isHost: true };
    expect(speakerName(participant)).toBe("Alan Turing");
  });
});
