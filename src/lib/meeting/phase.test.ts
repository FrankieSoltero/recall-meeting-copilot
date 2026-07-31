import { describe, expect, it } from "vitest";

import type { StatusEntry } from "./types";
import { meetingPhase, meetingPhaseLabel } from "./phase";

function status(code: string, updatedAt = "2026-07-30T10:00:00.000Z"): StatusEntry {
  return { code, subCode: null, updatedAt };
}

describe("meetingPhase", () => {
  it("is `connecting` before any status has arrived", () => {
    expect(meetingPhase([])).toBe("connecting");
  });

  it("is `waiting` while the bot is joining, held outside, or not yet recording", () => {
    for (const code of [
      "joining_call",
      "in_waiting_room",
      "in_call_not_recording",
    ]) {
      expect(meetingPhase([status(code)])).toBe("waiting");
    }
  });

  it("is `recording` once recording starts or is approved", () => {
    for (const code of ["in_call_recording", "recording_permission_allowed"]) {
      expect(meetingPhase([status(code)])).toBe("recording");
    }
  });

  it("is `ended` for the terminal non-failure codes", () => {
    for (const code of ["call_ended", "done"]) {
      expect(meetingPhase([status(code)])).toBe("ended");
    }
  });

  it("is `failed` for a fatal bot", () => {
    expect(meetingPhase([status("fatal")])).toBe("failed");
  });

  it("reads the LAST status, not the first — a finished meeting is never live", () => {
    // The bug this function exists to kill: the pill read "Live" post-call
    // because it reflected the SSE connection rather than the meeting.
    const finished = [
      status("joining_call", "2026-07-30T10:00:00.000Z"),
      status("in_call_recording", "2026-07-30T10:01:00.000Z"),
      status("call_ended", "2026-07-30T10:31:00.000Z"),
      status("done", "2026-07-30T10:33:00.000Z"),
    ];

    expect(meetingPhase(finished)).toBe("ended");
  });

  it("keeps a denied recording out of the `recording` phase", () => {
    expect(
      meetingPhase([
        status("in_call_not_recording", "2026-07-30T10:00:00.000Z"),
        status("recording_permission_denied", "2026-07-30T10:00:30.000Z"),
      ]),
    ).toBe("waiting");
  });

  it("falls back to the newest RECOGNIZED code when Recall adds a new one", () => {
    // Recall adds status codes over time; an unknown newest code must not
    // silently reset a recording meeting to "connecting".
    expect(
      meetingPhase([
        status("in_call_recording", "2026-07-30T10:01:00.000Z"),
        status("some_future_code", "2026-07-30T10:02:00.000Z"),
      ]),
    ).toBe("recording");
  });

  it("is `connecting` when no status is recognized at all", () => {
    expect(meetingPhase([status("some_future_code")])).toBe("connecting");
  });

  it("tolerates malformed input rather than throwing at render time", () => {
    expect(meetingPhase(undefined as unknown as StatusEntry[])).toBe("connecting");
    expect(meetingPhase([null as unknown as StatusEntry])).toBe("connecting");
    expect(
      meetingPhase([{ code: 7 } as unknown as StatusEntry]),
    ).toBe("connecting");
  });
});

describe("meetingPhaseLabel", () => {
  it("distinguishes the two waiting states an operator must act on", () => {
    expect(meetingPhaseLabel([status("in_waiting_room")])).toBe(
      "Waiting to be admitted",
    );
    expect(meetingPhaseLabel([status("joining_call")])).toBe("Connecting");
  });

  it("labels the recording, ended and failed states", () => {
    expect(meetingPhaseLabel([status("in_call_recording")])).toBe("Recording");
    expect(meetingPhaseLabel([status("recording_permission_allowed")])).toBe(
      "Recording",
    );
    expect(meetingPhaseLabel([status("call_ended")])).toBe("Ended");
    expect(meetingPhaseLabel([status("done")])).toBe("Ended");
    expect(meetingPhaseLabel([status("fatal")])).toBe("Failed");
  });

  it("says why a present bot is not recording", () => {
    expect(meetingPhaseLabel([status("recording_permission_denied")])).toBe(
      "Recording not permitted",
    );
  });

  it("labels the pre-status state", () => {
    expect(meetingPhaseLabel([])).toBe("Connecting");
  });
});
