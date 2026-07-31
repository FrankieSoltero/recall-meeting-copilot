"use client";

/**
 * The small colour dot that ties a row to a speaker.
 *
 * Identical markup appeared in four panes (`ChatFeed`, `ParticipantTimeline`,
 * `TalkTimeMeter`, `PostCallPanel`'s speaker stats). The colour already resolves
 * through `speakerColorVar`, so the palette was never the drift risk — the SIZE
 * was: four hand-copied sizing strings are four chances for one pane's dot to
 * end up a pixel off the others while claiming to mean the same thing.
 *
 * Always `aria-hidden`: the dot is a redundant encoding of the speaker name that
 * sits next to it in every call site, so announcing it would make a screen
 * reader read the same identity twice.
 *
 * NOT used by `StatusTimeline.StepDot` or `MeetingTimeline`'s node markers —
 * those are lifecycle/entry-kind markers whose size and shape encode state, not
 * speaker identity. Same circle, different meaning.
 */

import { speakerColorVar } from "../lib/meeting/speaker-color";

export type SpeakerDotProps = {
  /** `Participant.id`; the colour is a pure function of it. */
  participantId: number;
};

export function SpeakerDot({ participantId }: SpeakerDotProps) {
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: speakerColorVar(participantId) }}
      className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
    />
  );
}
