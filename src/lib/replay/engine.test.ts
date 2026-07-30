import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The store appends every dispatched event to `sessions/<botId>.jsonl`. That
// write is filesystem I/O and irrelevant to replay pacing, so it is stubbed:
// these tests assert on dispatched events, never on files. `readSession` — which
// the engine depends on — is deliberately left real.
vi.mock("../meeting/session-log", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../meeting/session-log")>();
  return { ...actual, appendEvent: vi.fn(async () => {}) };
});

import type { MeetingEvent } from "../recall/events";
import { readSession } from "../meeting/session-log";
import { __resetMeetingStore, getEvents, getState } from "../meeting/store";
import {
  __resetReplayForTests,
  DEFAULT_SESSION_PATH,
  REPLAY_INTERVAL_MS,
  startReplay,
} from "./engine";

/** Long enough to drain any fixture used here, whatever its length. */
const DRAIN_MS = REPLAY_INTERVAL_MS * 200;

function statusEvent(code: string): MeetingEvent {
  return {
    kind: "status",
    botId: "recorded-bot",
    code,
    subCode: null,
    updatedAt: "2026-07-30T12:00:00.000Z",
  };
}

function transcriptEvent(text: string): MeetingEvent {
  return {
    kind: "transcript",
    botId: "recorded-bot",
    final: true,
    participant: { id: 7, name: "Ada", isHost: true },
    words: [{ text, start: 1, end: 2 }],
  };
}

let tempDir: string;

beforeEach(async () => {
  vi.useFakeTimers();
  __resetReplayForTests();
  __resetMeetingStore();
  tempDir = await mkdtemp(path.join(tmpdir(), "replay-engine-"));
});

afterEach(async () => {
  __resetReplayForTests();
  __resetMeetingStore();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await rm(tempDir, { recursive: true, force: true });
});

describe("startReplay", () => {
  it("replays the demo fixture to an ended meeting under the new bot id", async () => {
    // Behavior row: "replay runs".
    const fixture = await readSession(DEFAULT_SESSION_PATH);

    const result = await startReplay();

    expect(result).toEqual({ botId: "replay-1" });

    await vi.advanceTimersByTimeAsync(DRAIN_MS);

    const dispatched = getEvents("replay-1");
    expect(dispatched).toHaveLength(fixture.length);
    expect(dispatched.map((event) => event.kind)).toEqual(
      fixture.map((event) => event.kind),
    );
    // Every event is rewritten to the replay bot id, never the recorded one.
    expect(dispatched.every((event) => event.botId === "replay-1")).toBe(true);
    expect(getState("replay-1")?.ended).toBe(true);
  });

  it("dispatches status events immediately and paces the rest at 350ms", async () => {
    // Behavior row: "replay runs" (pacing half of it).
    const sessionPath = path.join(tempDir, "paced.jsonl");
    await writeFile(
      sessionPath,
      [
        statusEvent("joining_call"),
        statusEvent("in_call_recording"),
        transcriptEvent("one"),
        transcriptEvent("two"),
      ]
        .map((event) => JSON.stringify(event))
        .join("\n") + "\n",
      "utf8",
    );

    await startReplay(sessionPath);

    // Leading status events land without waiting for a tick.
    await vi.advanceTimersByTimeAsync(0);
    expect(getEvents("replay-1")).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(REPLAY_INTERVAL_MS - 1);
    expect(getEvents("replay-1")).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(getEvents("replay-1")).toHaveLength(3);

    await vi.advanceTimersByTimeAsync(REPLAY_INTERVAL_MS);
    expect(getEvents("replay-1")).toHaveLength(4);
  });

  it("replays a custom session path", async () => {
    // Behavior row: "custom path".
    const sessionPath = path.join(tempDir, "custom.jsonl");
    await writeFile(
      sessionPath,
      [statusEvent("in_call_recording"), transcriptEvent("hello world")]
        .map((event) => JSON.stringify(event))
        .join("\n") + "\n",
      "utf8",
    );

    const result = await startReplay(sessionPath);
    expect(result).toEqual({ botId: "replay-1" });

    await vi.advanceTimersByTimeAsync(DRAIN_MS);

    const dispatched = getEvents("replay-1");
    expect(dispatched).toHaveLength(2);
    expect(dispatched[0]).toMatchObject({
      kind: "status",
      botId: "replay-1",
      code: "in_call_recording",
    });
    expect(dispatched[1]).toMatchObject({ kind: "transcript", botId: "replay-1" });
  });

  it("allocates monotonically increasing replay ids", async () => {
    // Behavior row: "id allocation".
    const first = await startReplay();
    expect(first).toEqual({ botId: "replay-1" });

    await vi.advanceTimersByTimeAsync(DRAIN_MS);

    const second = await startReplay();
    expect(second).toEqual({ botId: "replay-2" });
  });

  it("refuses a second concurrent replay and reports the in-flight id", async () => {
    // Behavior row: "concurrency".
    const first = await startReplay();
    expect(first).toEqual({ botId: "replay-1" });

    const second = await startReplay();
    expect(second).toEqual({ error: "already_running", botId: "replay-1" });

    // The refused start must not have dispatched anything of its own.
    await vi.advanceTimersByTimeAsync(DRAIN_MS);
    expect(getEvents("replay-2")).toHaveLength(0);
  });

  it("stops dispatching once the in-flight replay is aborted", async () => {
    const started = await startReplay();
    expect(started).toEqual({ botId: "replay-1" });

    await vi.advanceTimersByTimeAsync(REPLAY_INTERVAL_MS);
    const beforeAbort = getEvents("replay-1").length;
    expect(beforeAbort).toBeGreaterThan(0);

    __resetReplayForTests();
    await vi.advanceTimersByTimeAsync(DRAIN_MS);

    expect(getEvents("replay-1")).toHaveLength(beforeAbort);
  });

  it("frees the slot when the session file cannot be read", async () => {
    const missing = path.join(tempDir, "does-not-exist.jsonl");

    await expect(startReplay(missing)).rejects.toThrow();

    // The failed start must not wedge the single replay slot.
    const next = await startReplay();
    expect(next).toEqual({ botId: "replay-2" });
  });
});
