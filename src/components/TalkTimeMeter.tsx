"use client";

/**
 * Talk-time meter: one bar per participant, sized by that speaker's share of
 * total speaking time.
 *
 * Shares are computed with the largest-remainder method rather than plain
 * rounding, because three speakers at a third each must read 34/33/33 — not
 * 33/33/33, which visibly loses a percent and makes the meter look broken.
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
 * A talk-time-only speaker's display identity is recovered from `utterances`
 * (the transcript necessarily carries the participant that produced it); if even
 * that is unavailable, the row degrades to a `Speaker <id>` label rather than
 * being dropped.
 */

import type {
  MeetingState,
  ParticipantActivity,
  Utterance,
} from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

export type TalkTimeMeterProps = {
  /** Total speaking seconds, keyed by `Participant.id`. */
  talkTimeSeconds: MeetingState["talkTimeSeconds"];
  /** Everyone seen in the meeting, including silent participants. */
  participants: ParticipantActivity[];
  /**
   * Final transcript segments, used only to recover the display identity of a
   * speaker who has talk time but no participant record. Optional: omitting it
   * costs a name, never a row.
   */
  utterances?: Utterance[];
};

/** Display name for a participant; platforms omit the name surprisingly often. */
function speakerName(participant: Participant): string {
  const name = participant.name?.trim();
  return name !== undefined && name !== "" ? name : `Speaker ${participant.id}`;
}

/** Coerces a possibly missing / non-finite duration to a safe, non-negative one. */
function safeSeconds(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

type Share = { participant: Participant; seconds: number; percent: number };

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
 * Integer percentage shares that always sum to exactly 100 (or all-zero when
 * nobody has spoken yet, which is the only honest answer to 0/0).
 */
function computeShares(
  participants: ParticipantActivity[],
  talkTimeSeconds: MeetingState["talkTimeSeconds"],
  utterances: Utterance[],
): Share[] {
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

/** Formats speaking time as `m:ss`, for the secondary label on each bar. */
function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(safeSeconds(seconds)));
  const minutes = Math.floor(total / 60);

  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

export function TalkTimeMeter({
  talkTimeSeconds,
  participants,
  utterances = [],
}: TalkTimeMeterProps) {
  const shares = computeShares(participants, talkTimeSeconds, utterances);
  // Loudest first: the meter's whole job is to surface imbalance at a glance.
  const ordered = [...shares].sort((a, b) => b.seconds - a.seconds);

  return (
    <section
      aria-label="Talk time"
      className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
        Talk time
      </h2>

      {ordered.length === 0 ? (
        <p
          data-testid="talk-time-empty"
          className="px-4 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400"
        >
          No participants yet&hellip;
        </p>
      ) : (
        <ul className="flex flex-col gap-3 px-4 py-3">
          {ordered.map((share) => (
            <li
              key={share.participant.id}
              data-testid="talk-time-row"
              data-participant-id={share.participant.id}
              data-percent={share.percent}
            >
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="truncate font-medium text-zinc-700 dark:text-zinc-200">
                  {speakerName(share.participant)}
                </span>
                <span className="shrink-0 tabular-nums text-zinc-500 dark:text-zinc-400">
                  {share.percent}% &middot; {formatDuration(share.seconds)}
                </span>
              </div>

              <div
                role="meter"
                aria-label={`${speakerName(share.participant)} talk time share`}
                aria-valuenow={share.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-1 h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
              >
                <div
                  className="h-full rounded-full bg-sky-500 dark:bg-sky-400"
                  style={{ width: `${share.percent}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
