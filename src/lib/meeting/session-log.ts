/**
 * Per-bot JSONL session log.
 *
 * Every normalized `MeetingEvent` is appended as one JSON line to
 * `sessions/<botId>.jsonl`, giving a durable, human-readable record that a
 * meeting can be replayed from without re-running the bot.
 *
 * Two rules drive the design:
 *  - Logging is observability, never a dependency of ingestion: a write failure
 *    (full disk, unwritable directory, permissions) is caught and logged, never
 *    thrown, so a webhook is never rejected because the log misbehaved.
 *  - Reads are tolerant: a log truncated mid-write by a crash must still replay.
 *    Unparseable lines are warned about and skipped.
 *
 * Session files are runtime artifacts and are gitignored (`sessions/`); they may
 * contain meeting transcripts, so they must never be committed.
 */

import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { MeetingEvent } from "../recall/events";

/** Default log directory, relative to the process working directory. */
const DEFAULT_SESSIONS_DIR = "sessions";

/**
 * Characters allowed in a log filename. Bot ids arrive from Recall webhooks and
 * are therefore untrusted input: anything outside this set — path separators,
 * NUL, `..` — is replaced before it reaches the filesystem.
 */
const UNSAFE_FILENAME_CHARS = /[^A-Za-z0-9._-]/g;

/** Filename used when a bot id sanitizes down to nothing meaningful. */
const FALLBACK_BOT_ID = "unknown-bot";

let sessionsDir = DEFAULT_SESSIONS_DIR;

/**
 * Override the session log directory.
 *
 * This is a configuration/test seam: tests point it at a temp directory so they
 * never write into the repository. Production leaves it at the default.
 */
export function setSessionsDir(dir: string): void {
  sessionsDir = dir;
}

/** Restore the default session log directory (`sessions/`). */
export function resetSessionsDir(): void {
  sessionsDir = DEFAULT_SESSIONS_DIR;
}

/** The directory session logs are currently written to. */
export function getSessionsDir(): string {
  return sessionsDir;
}

/**
 * Sanitize an untrusted bot id into a single safe path segment.
 *
 * Guarantees the result contains no path separators and is not a relative path
 * component (`.` / `..`), so `sessionFilePath` can never escape the sessions
 * directory.
 */
function toSafeSegment(botId: string): string {
  const cleaned = botId.replace(UNSAFE_FILENAME_CHARS, "_");
  // A name made only of dots would still resolve as `.`/`..` on some platforms.
  if (cleaned.length === 0 || /^\.+$/.test(cleaned)) return FALLBACK_BOT_ID;
  return cleaned;
}

/** Absolute-or-relative path of the log file for `botId`. */
export function sessionFilePath(botId: string): string {
  return path.join(sessionsDir, `${toSafeSegment(botId)}.jsonl`);
}

/**
 * Serializes writes per log file.
 *
 * `mkdir` + `appendFile` is not atomic, so concurrent appends to the same bot
 * could race on directory creation; chaining them per file also keeps line order
 * deterministic under concurrent webhook deliveries.
 */
const writeQueues = new Map<string, Promise<void>>();

/**
 * Append one event to the bot's session log, creating the directory and file as
 * needed.
 *
 * Never throws and never rejects: write failures are logged and swallowed so the
 * caller's ingestion path is unaffected.
 */
export async function appendEvent(
  botId: string,
  event: MeetingEvent,
): Promise<void> {
  const filePath = sessionFilePath(botId);
  if (filePath !== path.join(sessionsDir, `${botId}.jsonl`)) {
    console.warn(
      `[session-log] bot id sanitized for filesystem safety: ${botId}`,
    );
  }

  const previous = writeQueues.get(filePath) ?? Promise.resolve();
  const next = previous.then(async () => {
    try {
      await mkdir(path.dirname(filePath), { recursive: true });
      await appendFile(filePath, `${JSON.stringify(event)}\n`, "utf8");
    } catch (cause) {
      console.error(
        `[session-log] failed to append event for bot ${botId}`,
        cause,
      );
    }
  });

  writeQueues.set(filePath, next);
  await next;
  // Drop the queue entry once this write is the last one, so long-running
  // processes do not retain an entry per bot forever.
  if (writeQueues.get(filePath) === next) writeQueues.delete(filePath);
}

/**
 * Read a session log back into events, in write order.
 *
 * Blank lines are ignored and unparseable lines are warned about and skipped, so
 * a log truncated by a crash still replays. Filesystem errors (a missing file,
 * for instance) reject — unlike writes, a failed read is the caller's problem to
 * handle rather than something to silently paper over.
 */
export async function readSession(filePath: string): Promise<MeetingEvent[]> {
  const raw = await readFile(filePath, "utf8");
  const events: MeetingEvent[] = [];

  raw.split(/\r?\n/).forEach((line, index) => {
    if (line.trim().length === 0) return;
    try {
      // Lines are written by `appendEvent`, so the shape is trusted here; only
      // JSON well-formedness is re-checked.
      events.push(JSON.parse(line) as MeetingEvent);
    } catch {
      console.warn(
        `[session-log] skipping unparseable line ${index + 1} in ${filePath}`,
      );
    }
  });

  return events;
}
