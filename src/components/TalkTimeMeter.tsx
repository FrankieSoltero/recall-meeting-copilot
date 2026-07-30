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

import { formatDuration, speakerName } from "../lib/meeting/format";
import { speakerColorVar } from "../lib/meeting/speaker-color";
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
      className="rounded-[7px] border border-edge bg-panel"
    >
      <h2 className="border-b border-edge px-4 py-2.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
        Talk time
      </h2>

      {ordered.length === 0 ? (
        <p
          data-testid="talk-time-empty"
          className="px-4 py-6 text-center text-sm text-ink-2"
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
                <span className="flex min-w-0 items-baseline gap-2">
                  <span
                    aria-hidden="true"
                    style={{
                      backgroundColor: speakerColorVar(share.participant.id),
                    }}
                    className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                  />
                  <span className="truncate font-medium text-ink">
                    {speakerName(share.participant)}
                  </span>
                </span>
                {/* Mono so the percentages align down the column as a ruler. */}
                <span className="shrink-0 font-mono text-[11px] text-ink-2">
                  {share.percent}% &middot; {formatDuration(share.seconds)}
                </span>
              </div>

              {/* A thin instrument bar: a `--color-grid` track, a fill in the
                  speaker's own colour. Height is 3px so a rail of meters reads
                  as one chart rather than a stack of buttons. */}
              <div
                role="meter"
                aria-label={`${speakerName(share.participant)} talk time share`}
                aria-valuenow={share.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-grid"
              >
                <div
                  style={{
                    width: `${share.percent}%`,
                    backgroundColor: speakerColorVar(share.participant.id),
                  }}
                  className="h-full rounded-full"
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
