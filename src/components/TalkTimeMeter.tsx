"use client";

/**
 * Talk-time meter: ONE stacked bar whose segments are each speaker's share of
 * total speaking time, plus a legend naming every participant.
 *
 * It was previously one bar per participant, stacked vertically. That shape
 * answered "how much did Ada talk?" but not the question the meter exists for —
 * "who dominated?" — because comparing bars that each start at the same left
 * edge is a length comparison across rows. A single stacked bar puts every share
 * on one axis, so imbalance is visible without reading a number, and it costs one
 * row of vertical space instead of N, which is what lets it sit in the always-
 * visible vitals strip rather than below the fold in a scrolling rail.
 *
 * The arithmetic — largest-remainder shares, and the union of `participants`
 * with the keys of `talkTimeSeconds` — lives in `lib/meeting/metrics.ts`, not
 * here. The exported meeting report states the same per-speaker numbers, and a
 * report that disagrees with the meter it was exported from is worse than no
 * report at all; one implementation makes that disagreement impossible. This
 * component is the rendering only: order the rows loudest-first and paint them.
 */

import { SpeakerDot } from "./SpeakerDot";
import { formatDuration, speakerName } from "../lib/meeting/format";
import { talkShares } from "../lib/meeting/metrics";
import { speakerColorVar } from "../lib/meeting/speaker-color";
import type {
  MeetingState,
  ParticipantActivity,
  Utterance,
} from "../lib/meeting/types";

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

export function TalkTimeMeter({
  talkTimeSeconds,
  participants,
  utterances = [],
}: TalkTimeMeterProps) {
  const shares = talkShares(participants, talkTimeSeconds, utterances);
  // Loudest first: the meter's whole job is to surface imbalance at a glance.
  const ordered = [...shares].sort((a, b) => b.seconds - a.seconds);

  if (ordered.length === 0) {
    return (
      <section aria-label="Talk time" className="min-w-0">
        <p data-testid="talk-time-empty" className="text-xs text-ink-2">
          No participants yet&hellip;
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Talk time" className="flex min-w-0 flex-col gap-2">
      {/*
        The bar itself is decorative: every value it encodes is stated as text in
        the legend below, so announcing it again would make a screen reader read
        the same shares twice. `title` gives a mouse user the same pairing.
      */}
      <div
        aria-hidden="true"
        data-testid="talk-time-bar"
        className="flex h-[6px] w-full overflow-hidden rounded-full bg-grid"
      >
        {ordered
          // A 0% segment paints nothing but still owns a hover target; the
          // legend is where a silent participant is reported.
          .filter((share) => share.percent > 0)
          .map((share) => (
            <div
              key={share.participant.id}
              data-testid="talk-time-segment"
              data-participant-id={share.participant.id}
              data-percent={share.percent}
              title={`${speakerName(share.participant)} ${share.percent}%`}
              style={{
                width: `${share.percent}%`,
                backgroundColor: speakerColorVar(share.participant.id),
              }}
              className="h-full"
            />
          ))}
      </div>

      <ul className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {ordered.map((share) => (
          <li
            key={share.participant.id}
            data-testid="talk-time-row"
            data-participant-id={share.participant.id}
            data-percent={share.percent}
            className="flex min-w-0 items-baseline gap-1.5 text-xs"
          >
            <SpeakerDot participantId={share.participant.id} />
            <span className="truncate font-medium text-ink">
              {speakerName(share.participant)}
            </span>
            {/* Mono so the numbers stay a readable ruler as the legend wraps. */}
            <span className="shrink-0 font-mono text-[11px] text-ink-2">
              {share.percent}% &middot; {formatDuration(share.seconds)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
