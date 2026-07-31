/**
 * Meeting phase — what the MEETING is doing, derived from the bot's statuses.
 *
 * This exists because the header pill used to render the SSE connection state
 * ("Live" when the `EventSource` was open), which answers a question nobody
 * asked: a finished meeting with a healthy socket read "Live" for as long as the
 * tab stayed open. Connection health and meeting phase are genuinely different
 * signals, so they are now derived separately and rendered separately.
 *
 * Pure and dependency-free on purpose: the phase is a fold over the status list,
 * so it is unit-testable without a DOM and reusable anywhere the state is
 * available (page header, list rows, future notifications).
 */

import type { StatusEntry } from "./types";

/** The states a meeting can be in, from the reader's point of view. */
export type MeetingPhase =
  | "connecting"
  | "waiting"
  | "recording"
  | "ended"
  | "failed";

/**
 * Recall status code → (phase, label).
 *
 * Exhaustive over the codes this app expects. Two codes deliberately do NOT map
 * to `recording`:
 *
 *  - `in_call_not_recording` — the bot is present but capturing nothing, which
 *    is a waiting state for the user even though the bot has "arrived".
 *  - `recording_permission_denied` — same, plus a reason worth naming, since a
 *    silent "waiting" would read as a transient state that will resolve itself.
 */
const PHASE_BY_CODE: Record<string, { phase: MeetingPhase; label: string }> = {
  joining_call: { phase: "waiting", label: "Connecting" },
  in_waiting_room: { phase: "waiting", label: "Waiting to be admitted" },
  in_call_not_recording: { phase: "waiting", label: "Connecting" },
  recording_permission_denied: {
    phase: "waiting",
    label: "Recording not permitted",
  },
  recording_permission_allowed: { phase: "recording", label: "Recording" },
  in_call_recording: { phase: "recording", label: "Recording" },
  call_ended: { phase: "ended", label: "Ended" },
  done: { phase: "ended", label: "Ended" },
  fatal: { phase: "failed", label: "Failed" },
};

/** The state shown before any status has arrived. */
const INITIAL = { phase: "connecting" as MeetingPhase, label: "Connecting" };

/**
 * Resolves the newest status this app understands.
 *
 * Statuses arrive sorted by `updatedAt` (see `reducer.withStatusEntry`), so the
 * last entry is the current one — but Recall adds status codes over time, and an
 * unrecognized newest code must not knock a recording meeting back to
 * "connecting". Scanning backwards for the newest RECOGNIZED code degrades to
 * "slightly stale but true" instead of "confidently wrong".
 *
 * Entries are validated rather than trusted: `statuses` is webhook-derived, and
 * `Object.hasOwn` keeps a code like `constructor` from resolving an inherited
 * prototype value (mirrors the discipline in `StatusTimeline`).
 */
function resolve(statuses: StatusEntry[]): { phase: MeetingPhase; label: string } {
  if (!Array.isArray(statuses)) return INITIAL;

  for (let index = statuses.length - 1; index >= 0; index -= 1) {
    const code = statuses[index]?.code;
    if (typeof code !== "string") continue;

    if (Object.hasOwn(PHASE_BY_CODE, code)) return PHASE_BY_CODE[code];
  }

  return INITIAL;
}

/** The meeting's current phase. Never throws; unknown input yields `connecting`. */
export function meetingPhase(statuses: StatusEntry[]): MeetingPhase {
  return resolve(statuses).phase;
}

/**
 * Short human label for the current phase.
 *
 * Lives beside the phase rather than in the component because the wording is
 * code-specific, not phase-specific: `in_waiting_room` and `joining_call` are
 * both `waiting`, but only one of them is asking the operator to do something.
 */
export function meetingPhaseLabel(statuses: StatusEntry[]): string {
  return resolve(statuses).label;
}
