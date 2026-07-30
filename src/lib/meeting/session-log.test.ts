import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  appendEvent,
  getSessionsDir,
  readSession,
  resetSessionsDir,
  sessionFilePath,
  setSessionsDir,
} from "./session-log";
import type { MeetingEvent } from "../recall/events";

/** Every event kind, so the roundtrip covers the whole union. */
const EVENTS: MeetingEvent[] = [
  {
    kind: "status",
    botId: "bot-1",
    code: "in_call_recording",
    subCode: null,
    updatedAt: "2026-07-30T12:00:00.000Z",
  },
  {
    kind: "transcript",
    botId: "bot-1",
    final: true,
    participant: { id: 7, name: "Ada", isHost: true },
    words: [
      { text: "hello", start: 1.5, end: 1.9 },
      { text: "world", start: 2, end: null },
    ],
  },
  {
    kind: "participant",
    botId: "bot-1",
    action: "chat",
    participant: { id: 8, name: null, isHost: false },
    relativeTs: 12.25,
    message: "hi there",
  },
];

let tempRoot: string;

beforeEach(async () => {
  tempRoot = await mkdtemp(path.join(tmpdir(), "session-log-"));
  setSessionsDir(path.join(tempRoot, "sessions"));
});

afterEach(async () => {
  resetSessionsDir();
  vi.restoreAllMocks();
  await rm(tempRoot, { recursive: true, force: true });
});

describe("sessions dir", () => {
  it("defaults to `sessions` relative to the working directory", () => {
    resetSessionsDir();
    expect(getSessionsDir()).toBe("sessions");
  });
});

describe("appendEvent + readSession", () => {
  it("roundtrips every appended event, in order and deep-equal", async () => {
    for (const event of EVENTS) {
      await appendEvent("bot-1", event);
    }

    const events = await readSession(sessionFilePath("bot-1"));

    expect(events).toEqual(EVENTS);
  });

  it("writes one JSON line per event, creating the sessions dir", async () => {
    await appendEvent("bot-1", EVENTS[0]);
    await appendEvent("bot-1", EVENTS[1]);

    const raw = await readFile(sessionFilePath("bot-1"), "utf8");
    const lines = raw.split("\n").filter((line) => line.length > 0);

    expect(lines).toHaveLength(2);
    expect(raw.endsWith("\n")).toBe(true);
  });

  it("keeps each bot's events in its own file", async () => {
    await appendEvent("bot-1", EVENTS[0]);
    await appendEvent("bot-2", EVENTS[1]);

    await expect(readSession(sessionFilePath("bot-1"))).resolves.toEqual([
      EVENTS[0],
    ]);
    await expect(readSession(sessionFilePath("bot-2"))).resolves.toEqual([
      EVENTS[1],
    ]);
  });

  it("never escapes the sessions dir for a path-traversing bot id", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await appendEvent("../../evil", EVENTS[0]);

    const written = sessionFilePath("../../evil");
    expect(path.dirname(path.resolve(written))).toBe(
      path.resolve(getSessionsDir()),
    );
    await expect(readSession(written)).resolves.toEqual([EVENTS[0]]);
    expect(warn).toHaveBeenCalled();
  });
});

describe("readSession", () => {
  it("skips an unparseable line and warns, returning the valid events", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = sessionFilePath("bot-1");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      file,
      [
        JSON.stringify(EVENTS[0]),
        "{ not json",
        "",
        JSON.stringify(EVENTS[2]),
        "",
      ].join("\n"),
      "utf8",
    );

    const events = await readSession(file);

    expect(events).toEqual([EVENTS[0], EVENTS[2]]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe("appendEvent error handling", () => {
  it("resolves without throwing and logs when the sessions dir is unwritable", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    // A regular file where a parent directory is expected: mkdir fails ENOTDIR.
    const blocker = path.join(tempRoot, "blocker");
    await writeFile(blocker, "not a directory", "utf8");
    setSessionsDir(path.join(blocker, "sessions"));

    await expect(appendEvent("bot-1", EVENTS[0])).resolves.toBeUndefined();

    expect(error).toHaveBeenCalledTimes(1);
    expect(String(error.mock.calls[0]?.[0])).toContain("bot-1");
  });
});
