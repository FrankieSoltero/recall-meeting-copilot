/**
 * Derived meeting numbers: how long the session reaches, and who spoke for how
 * much of it.
 *
 * Both functions used to live PRIVATELY inside the components that render them
 * — `elapsedSeconds` in the bot page, the largest-remainder share maths in
 * `TalkTimeMeter`. That was fine while the screen was the only consumer. The
 * exported meeting report is a second consumer, and a report that disagrees
 * with the screen it was exported from is worse than no report at all, so the
 * arithmetic is stated once here and read by both.
 *
 * Pure and dependency-free, like `phase.ts` and `format.ts`: no clock, no
 * randomness, no DOM. Every input is webhook-derived and therefore untrusted,
 * so non-finite and negative values are absorbed rather than propagated.
 */

import type { Participant } from "../recall/events";
import type { MeetingState, ParticipantActivity, Utterance } from "./types";

/** `Math.max` that ignores the non-finite values webhook data can carry. */
function later(current: number, candidate: number): number {
  return Number.isFinite(candidate) && candidate > current ? candidate : current;
}

/**
 * How far into the meeting the data reaches, in seconds from recording start.
 *
 * Deliberately derived from the event streams rather than from a ticking clock:
 * every timestamp in `MeetingState` is already relative to recording start, so
 * the newest moment across speech, presence and chat IS the elapsed time. A
 * `setInterval` would re-render the whole page every second to animate a number
 * nobody is watching, and would drift away from the axis it sits above the
 * moment the stream stalls — showing 12:00 elapsed on a feed that died at 4:10.
 */
export function elapsedSeconds(state: MeetingState): number {
  let latest = 0;

  for (const utterance of state.utterances) {
    latest = later(latest, utterance.start);
    latest = later(latest, utterance.end);
  }
  for (const activity of state.participants) {
    for (const event of activity.events) latest = later(latest, event.relativeTs);
  }
  for (const message of state.chat) latest = later(latest, message.relativeTs);

  return latest;
}

/** One speaker's slice of the meeting's total speaking time. */
export type TalkShare = {
  participant: Participant;
  seconds: number;
  /** Integer percent; the set sums to exactly 100, or to 0 before anyone speaks. */
  percent: number;
};

/** Coerces a possibly missing / non-finite duration to a safe, non-negative one. */
function safeSeconds(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/**
 * Recovers a display identity for a speaker id that has no participant record,
 * preferring the participant carried by that speaker's own transcript segments.
 * Falls back to a nameless participant, which `speakerName` renders as
 * `Speaker <id>`.
 */
function identify(id: number, utterances: Utterance[]): Participant {
  const spoken = utterances.find(
    (utterance) => utterance.participant.id === id,
  );

  return spoken?.participant ?? { id, name: null, isHost: false };
}

/**
 * Per-speaker talk time and integer percentage shares that always sum to
 * exactly 100 (or all-zero when nobody has spoken yet, which is the only honest
 * answer to 0/0).
 *
 * Shares use the largest-remainder method rather than plain rounding, because
 * three speakers at a third each must read 34/33/33 — not 33/33/33, which
 * visibly loses a percent and makes the meter look broken.
 *
 * The row set is the UNION of `participants` and the keys of `talkTimeSeconds`,
 * because neither source alone is complete:
 *
 *  - `participants` is populated only from `participant_events.join`/`leave`, so
 *    a speaker whose join was never delivered (bot admitted after they joined, or
 *    a dropped webhook) would otherwise vanish from the headline feature despite
 *    having accrued talk time.
 *  - `talkTimeSeconds` only ever gains a key once someone speaks, so a
 *    participant who joined and stayed silent still deserves a row (at 0%),
 *    which is exactly the signal a facilitator wants.
 *
 * Rows come back in participant order, silent-but-present speakers included;
 * callers that want "loudest first" sort the result themselves.
 */
export function talkShares(
  participants: ParticipantActivity[],
  talkTimeSeconds: MeetingState["talkTimeSeconds"],
  utterances: Utterance[],
): TalkShare[] {
  const rows = participants.map((activity) => ({
    participant: activity.participant,
    seconds: safeSeconds(talkTimeSeconds[activity.participant.id]),
  }));

  // Anyone with accrued talk time but no participant record: keep them.
  const seen = new Set(rows.map((row) => row.participant.id));

  for (const key of Object.keys(talkTimeSeconds)) {
    const id = Number(key);
    if (!Number.isFinite(id) || seen.has(id)) continue;

    seen.add(id);
    rows.push({
      participant: identify(id, utterances),
      seconds: safeSeconds(talkTimeSeconds[id]),
    });
  }

  const total = rows.reduce((sum, row) => sum + row.seconds, 0);

  if (total <= 0) {
    return rows.map((row) => ({ ...row, percent: 0 }));
  }

  const exact = rows.map((row) => (row.seconds / total) * 100);
  const percents = exact.map((value) => Math.floor(value));
  let leftover = 100 - percents.reduce((sum, value) => sum + value, 0);

  // Hand the rounding leftovers to the largest fractional parts first.
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder);

  for (const { index } of byRemainder) {
    if (leftover <= 0) break;
    percents[index] += 1;
    leftover -= 1;
  }

  return rows.map((row, index) => ({ ...row, percent: percents[index] }));
}
