"use client";

/**
 * Participant timeline: one row per attendee, with every join/leave marker in
 * event order.
 *
 * Markers are not collapsed into a single "present from X to Y" range on
 * purpose — a participant who drops and rejoins mid-meeting is exactly the
 * detail this pane exists to make visible.
 */

import { formatTimestamp, speakerName } from "../lib/meeting/format";
import { speakerColorVar } from "../lib/meeting/speaker-color";
import type { ParticipantActivity } from "../lib/meeting/types";

export type ParticipantTimelineProps = {
  /** Everyone seen in the meeting, with their join/leave events. */
  participants: ParticipantActivity[];
};

export function ParticipantTimeline({ participants }: ParticipantTimelineProps) {
  return (
    <section
      aria-label="Participants"
      className="rounded-[7px] border border-edge bg-panel"
    >
      <h2 className="border-b border-edge px-4 py-2.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
        Participants
      </h2>

      {participants.length === 0 ? (
        <p
          data-testid="participants-empty"
          className="px-4 py-6 text-center text-sm text-ink-2"
        >
          No participants yet&hellip;
        </p>
      ) : (
        <ul className="flex flex-col gap-2 px-4 py-3">
          {participants.map((activity) => (
            <li
              key={activity.participant.id}
              data-testid="participant-row"
              data-participant-id={activity.participant.id}
              className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
            >
              <span className="flex items-baseline gap-2">
                <span
                  aria-hidden="true"
                  style={{
                    backgroundColor: speakerColorVar(activity.participant.id),
                  }}
                  className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                />
                <span className="text-xs font-medium text-ink">
                  {speakerName(activity.participant)}
                </span>
              </span>

              {activity.events.map((event, index) => (
                <span
                  // Index is part of the key by necessity: the same participant
                  // can legitimately produce two identical (action, ts) pairs.
                  key={`${event.action}-${event.relativeTs}-${index}`}
                  data-testid="participant-marker"
                  // A join is presence, not success, so it borrows the same
                  // `--color-live` the timeline's join node uses; a leave is
                  // neutral. Neither is a pill any more — a hairline chip keeps
                  // the rail reading as telemetry.
                  style={{
                    color:
                      event.action === "join"
                        ? "var(--color-live)"
                        : "var(--color-ink-2)",
                  }}
                  className="rounded-[4px] border border-grid px-1.5 py-px font-mono text-[10px]"
                >
                  {event.action === "join" ? "Joined" : "Left"}{" "}
                  {formatTimestamp(event.relativeTs)}
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
