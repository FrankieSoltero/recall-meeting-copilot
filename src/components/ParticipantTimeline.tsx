"use client";

/**
 * Participant timeline: one row per attendee, with every join/leave marker in
 * event order.
 *
 * Markers are not collapsed into a single "present from X to Y" range on
 * purpose — a participant who drops and rejoins mid-meeting is exactly the
 * detail this pane exists to make visible.
 */

import type { ParticipantActivity } from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

export type ParticipantTimelineProps = {
  /** Everyone seen in the meeting, with their join/leave events. */
  participants: ParticipantActivity[];
};

/**
 * Formats seconds-from-recording-start as `m:ss`.
 *
 * Minutes are intentionally not wrapped at 60 — a 75-minute meeting reads
 * `75:04` rather than restarting, which is what a meeting timeline wants.
 */
function formatTimestamp(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(total / 60);

  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

/** Display name for a participant; platforms omit the name surprisingly often. */
function speakerName(participant: Participant): string {
  const name = participant.name?.trim();
  return name !== undefined && name !== "" ? name : `Speaker ${participant.id}`;
}

export function ParticipantTimeline({ participants }: ParticipantTimelineProps) {
  return (
    <section
      aria-label="Participants"
      className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
        Participants
      </h2>

      {participants.length === 0 ? (
        <p
          data-testid="participants-empty"
          className="px-4 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400"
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
              <span className="text-xs font-medium text-zinc-700 dark:text-zinc-200">
                {speakerName(activity.participant)}
              </span>

              {activity.events.map((event, index) => (
                <span
                  // Index is part of the key by necessity: the same participant
                  // can legitimately produce two identical (action, ts) pairs.
                  key={`${event.action}-${event.relativeTs}-${index}`}
                  data-testid="participant-marker"
                  className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                    event.action === "join"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                      : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                  }`}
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
