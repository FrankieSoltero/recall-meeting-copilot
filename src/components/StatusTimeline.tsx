"use client";

/**
 * Bot status stepper: every status change ordered by `updatedAt` (Recall does
 * not deliver them chronologically — see `reducer.withStatusEntry`) laid out as
 * ONE horizontal row, plus the banners for the states an operator has to act on.
 *
 * Recall's status codes are operator-hostile on their own (`in_waiting_room`
 * reads as informational when it actually means "your bot is stuck outside"), so
 * every code is paired with a plain-language hint from `STATUS_HINTS` and the
 * three states that need attention are lifted out of the list into banners.
 *
 * The hint is PRINTED for the current step only. It is a call to action ("let it
 * in"), and only the step the bot is actually on can be acted on; printing all of
 * them made the panel tall enough that it pushed the rest of the rail off screen.
 * Past and future steps keep their exact wording in a `title`, so nothing is
 * lost — it is one hover away.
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

/**
 * The states that make a step shout.
 *
 * A failed bot and a denied recording are the two outcomes an operator must not
 * be able to miss, so their step wears `--color-flag` — the same single alarm
 * token the banners use — instead of the neutral "current" colour.
 */
const FAILURE_CODES = new Set(["fatal", "recording_permission_denied"]);

/**
 * The mandatory spine of a session that goes well, used for ONE purpose: drawing
 * the steps that have not happened yet as outlines.
 *
 * It is never used to decide what DID happen — the past/current portion of the
 * stepper is the `statuses` array verbatim, so a meeting that detoured through
 * `in_waiting_room`, was denied permission, or died shows exactly that. The
 * conditional codes are deliberately absent: `in_waiting_room` and the
 * permission pair are things that MAY happen, and drawing them as pending would
 * promise an admission prompt to a meeting that will never see one.
 */
const FUTURE_SPINE = ["in_call_recording", "call_ended", "done"];

/** Where a step sits relative to the bot's current status. */
type StepState = "past" | "current" | "future";

type Step = {
  code: string;
  subCode: string | null;
  /** ISO-8601 wall clock, or `null` for a step that has not happened. */
  updatedAt: string | null;
  state: StepState;
};

/**
 * The steps to draw: what happened, then what is still expected.
 *
 * Everything through the current step comes from `statuses` untouched. The tail
 * is projected from `FUTURE_SPINE`, minus anything already seen (a flapping
 * status must not reappear as "pending") and minus everything up to and
 * including the current code. A terminal or failed current status projects
 * nothing: there is no honest "next" after `done` or `fatal`.
 */
function stepsFor(statuses: StatusEntry[]): Step[] {
  if (statuses.length === 0) return [];

  const lastIndex = statuses.length - 1;
  const current = statuses[lastIndex];

  const happened: Step[] = statuses.map((entry, index) => ({
    code: entry.code,
    subCode: entry.subCode,
    updatedAt: entry.updatedAt,
    state: index === lastIndex ? "current" : "past",
  }));

  if (current.code === "done" || FAILURE_CODES.has(current.code)) {
    return happened;
  }

  const seen = new Set(statuses.map((entry) => entry.code));
  const spineIndex = FUTURE_SPINE.indexOf(current.code);
  const pending = FUTURE_SPINE.slice(spineIndex + 1).filter(
    (code) => !seen.has(code),
  );

  return [
    ...happened,
    ...pending.map(
      (code): Step => ({
        code,
        subCode: null,
        updatedAt: null,
        state: "future",
      }),
    ),
  ];
}

/** The dot's fill, ring and the label colour, per step state. */
function toneFor(step: Step): {
  tone: "flag" | "live" | "muted";
  color: string;
} {
  if (step.state !== "current") {
    return { tone: "muted", color: "var(--color-ink-2)" };
  }

  return FAILURE_CODES.has(step.code)
    ? { tone: "flag", color: "var(--color-flag)" }
    : { tone: "live", color: "var(--color-live)" };
}

function StepDot({ step, color }: { step: Step; color: string }) {
  // Past = muted fill, current = tone fill with a soft ring, future = outline
  // only. Shape carries the state as well as colour, so the row still reads
  // when the colours do not (print, low vision, forced-colours mode).
  const style: React.CSSProperties =
    step.state === "future"
      ? { borderColor: "var(--color-grid)" }
      : {
          backgroundColor:
            step.state === "current"
              ? color
              : "color-mix(in oklab, var(--color-ink-2) 55%, transparent)",
          borderColor: "transparent",
          boxShadow:
            step.state === "current"
              ? `0 0 0 3px color-mix(in oklab, ${color} 22%, transparent)`
              : undefined,
        };

  return (
    <span
      aria-hidden="true"
      style={style}
      className="h-1.5 w-1.5 shrink-0 rounded-full border"
    />
  );
}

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
  const steps = stepsFor(statuses);

  return (
    <section
      aria-label="Bot status"
      className="flex flex-col gap-2 rounded-[7px] border border-edge bg-panel px-4 py-3"
    >
      {banners.map((entry) => (
        <StatusBanner key={`${entry.code}-${entry.updatedAt}`} entry={entry} />
      ))}

      {steps.length === 0 ? (
        <p data-testid="status-empty" className="text-xs text-ink-2">
          No status updates yet&hellip;
        </p>
      ) : (
        // The stepper — and only the stepper — scrolls sideways, and only when
        // a long status history genuinely overflows. The page itself must never
        // gain a horizontal scrollbar, which is what a bare `flex` row of
        // unbreakable mono codes would eventually cause.
        <ol
          data-testid="status-stepper"
          className="flex items-start gap-2 overflow-x-auto pb-0.5"
        >
          {steps.map((step, index) => {
            const hint = hintFor(step.code);
            const { tone, color } = toneFor(step);

            return (
              <li
                // Recall can redeliver the same (code, timestamp) pair, so the
                // index is part of the key: position in the ordered list is the
                // only thing that distinguishes two otherwise identical steps.
                key={`${step.code}-${step.updatedAt ?? "pending"}-${index}`}
                data-testid="status-entry"
                data-code={step.code}
                data-state={step.state}
                data-tone={tone}
                // The current step prints its hint, so a duplicate tooltip
                // would just repeat what is already on screen.
                title={step.state === "current" ? undefined : hint}
                className="flex shrink-0 items-start gap-2"
              >
                {index === 0 ? null : (
                  <span
                    aria-hidden="true"
                    className="mt-[7px] h-px w-5 shrink-0 bg-grid"
                  />
                )}

                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <StepDot step={step} color={color} />
                    <span
                      style={{ color }}
                      className={`font-mono text-[11px] font-medium ${
                        step.state === "future" ? "opacity-60" : ""
                      }`}
                    >
                      {step.code}
                    </span>
                    {step.subCode === null ? null : (
                      <span className="font-mono text-[11px] text-ink-2">
                        {step.subCode}
                      </span>
                    )}
                  </span>

                  {step.updatedAt === null ? null : (
                    <time
                      dateTime={step.updatedAt}
                      className="pl-[calc(0.375rem+0.375rem)] font-mono text-[10px] text-ink-2"
                    >
                      {formatClockTime(step.updatedAt)}
                    </time>
                  )}

                  {step.state === "current" && hint !== undefined ? (
                    <span className="pl-[calc(0.375rem+0.375rem)] text-[11px] text-ink-2">
                      {hint}
                    </span>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
