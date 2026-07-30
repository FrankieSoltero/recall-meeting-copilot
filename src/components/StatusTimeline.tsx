"use client";

/**
 * Bot status timeline: every status change ordered by `updatedAt` (Recall does
 * not deliver them chronologically — see `reducer.withStatusEntry`), each
 * translated into a human hint, plus the banners for the states an operator has
 * to act on.
 *
 * Recall's status codes are operator-hostile on their own (`in_waiting_room`
 * reads as informational when it actually means "your bot is stuck outside"), so
 * every code is paired with a plain-language hint from `STATUS_HINTS` and the
 * three states that need attention are lifted out of the list into banners.
 *
 * Banner lifetimes differ on purpose (see `bannersFor`): the waiting-room prompt
 * is a live call to action and disappears the moment the bot is admitted, while
 * the two failure banners are sticky — a denied recording or a fatal bot is
 * still the headline of the session ten statuses later.
 */

import type { StatusEntry } from "../lib/meeting/types";

/**
 * Human hint per Recall bot status code.
 *
 * Exhaustive over the codes this app expects; an unrecognized code still gets a
 * timeline row (with its raw code and timestamp), just without a hint. Recall
 * adds status codes over time and a missing hint must never hide the event.
 */
export const STATUS_HINTS: Record<string, string> = {
  joining_call: "Bot is connecting to the meeting",
  in_waiting_room: "Bot is waiting to be admitted — let it in",
  in_call_not_recording: "In the call, recording not started",
  recording_permission_allowed: "Recording approved by host",
  recording_permission_denied: "Host denied recording permission",
  in_call_recording: "Recording in progress",
  call_ended: "Call over — processing media",
  done: "Media ready",
  fatal: "Bot failed — see sub-code",
};

/** Codes that get their own banner, and how loudly each one shouts. */
const BANNER_SEVERITY: Record<string, "error" | "warning"> = {
  fatal: "error",
  recording_permission_denied: "error",
  in_waiting_room: "warning",
};

/**
 * Codes whose banner stays up once seen. Everything else is "current state
 * only": the banner is shown while the code is the newest status and retracted
 * as soon as a later status supersedes it.
 */
const STICKY_BANNER_CODES = new Set(["fatal", "recording_permission_denied"]);

/**
 * Safe lookups into the plain-object maps above.
 *
 * `entry.code` is webhook-derived input, and a bare `MAP[code]` would resolve
 * inherited prototype keys — `constructor` or `toString` would yield a FUNCTION
 * where a string is expected, which React throws on when rendered. Mirrors the
 * `Object.hasOwn` discipline already applied in `src/lib/recall/events.ts`.
 */
function hintFor(code: string): string | undefined {
  return Object.hasOwn(STATUS_HINTS, code) ? STATUS_HINTS[code] : undefined;
}

function severityFor(code: string): "error" | "warning" | undefined {
  return Object.hasOwn(BANNER_SEVERITY, code) ? BANNER_SEVERITY[code] : undefined;
}

/**
 * Banner styling per severity, in design tokens.
 *
 * The palette has ONE alarm colour (`--color-flag`) on purpose, so severity is
 * encoded by how loudly the banner uses it rather than by inventing a second
 * hue: an error is filled and flag-coloured throughout, a warning only wears a
 * flag-coloured edge with neutral text. Both stay legible in either theme
 * because every value resolves through a token.
 */
const SEVERITY_STYLES: Record<
  "error" | "warning",
  { className: string; style: React.CSSProperties }
> = {
  error: {
    className: "border-flag text-flag",
    style: {
      backgroundColor: "color-mix(in oklab, var(--color-flag) 10%, transparent)",
    },
  },
  warning: {
    className: "text-ink",
    style: {
      borderColor: "color-mix(in oklab, var(--color-flag) 45%, transparent)",
      backgroundColor: "color-mix(in oklab, var(--color-flag) 4%, transparent)",
    },
  },
};

export type StatusTimelineProps = {
  /** Bot status changes, oldest first. */
  statuses: StatusEntry[];
};

/**
 * Wall-clock time for a status entry.
 *
 * Status timestamps are Recall's ISO-8601 wall clock (unlike every other
 * timestamp in this app, which is seconds from recording start), so they are
 * rendered as a local time-of-day. An unparseable value falls back to the raw
 * string rather than rendering "Invalid Date".
 */
function formatClockTime(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return isoTimestamp;

  return parsed.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** The status entries that currently deserve a banner, in timeline order. */
function bannersFor(statuses: StatusEntry[]): StatusEntry[] {
  const latest = statuses[statuses.length - 1];

  return statuses.filter((entry, index) => {
    if (severityFor(entry.code) === undefined) return false;

    // Sticky codes: keep only the most recent occurrence so a flapping status
    // cannot stack duplicate banners.
    if (STICKY_BANNER_CODES.has(entry.code)) {
      return !statuses
        .slice(index + 1)
        .some((later) => later.code === entry.code);
    }

    return entry === latest;
  });
}

function StatusBanner({ entry }: { entry: StatusEntry }) {
  const severity = severityFor(entry.code) ?? "warning";
  const hint = hintFor(entry.code);
  const tone = SEVERITY_STYLES[severity];

  return (
    <div
      role="alert"
      data-testid={`status-banner-${entry.code}`}
      data-severity={severity}
      style={tone.style}
      className={`rounded-[5px] border px-3 py-2 text-xs ${tone.className}`}
    >
      <p className="font-mono text-[11px] font-medium">
        {entry.code}
        {entry.subCode === null ? null : (
          <span className="ml-1.5 opacity-70">{entry.subCode}</span>
        )}
      </p>
      {hint === undefined ? null : <p className="mt-0.5">{hint}</p>}
    </div>
  );
}

export function StatusTimeline({ statuses }: StatusTimelineProps) {
  const banners = bannersFor(statuses);

  return (
    <section
      aria-label="Bot status"
      className="rounded-[7px] border border-edge bg-panel"
    >
      <h2 className="border-b border-edge px-4 py-2.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
        Bot status
      </h2>

      <div className="flex flex-col gap-2 px-4 py-3">
        {banners.map((entry) => (
          <StatusBanner key={`${entry.code}-${entry.updatedAt}`} entry={entry} />
        ))}

        {statuses.length === 0 ? (
          <p
            data-testid="status-empty"
            className="py-3 text-center text-sm text-ink-2"
          >
            No status updates yet&hellip;
          </p>
        ) : (
          <ol className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
            {statuses.map((entry, index) => (
              <li
                // Recall can redeliver the same (code, timestamp) pair, so the
                // index is part of the key: position in the ordered list is the
                // only thing that distinguishes two otherwise identical entries.
                key={`${entry.code}-${entry.updatedAt}-${index}`}
                data-testid="status-entry"
                data-code={entry.code}
                className="flex flex-wrap items-baseline gap-x-2 text-xs"
              >
                <span className="font-mono text-[11px] font-medium text-ink">
                  {entry.code}
                </span>
                {entry.subCode === null ? null : (
                  <span className="font-mono text-[11px] text-ink-2">
                    {entry.subCode}
                  </span>
                )}
                <time
                  dateTime={entry.updatedAt}
                  className="ml-auto shrink-0 font-mono text-[11px] text-ink-2"
                >
                  {formatClockTime(entry.updatedAt)}
                </time>
                <span className="basis-full text-ink-2">
                  {hintFor(entry.code) ?? ""}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
