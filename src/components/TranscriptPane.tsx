"use client";

/**
 * Live transcript pane: finalized utterances in arrival order, with the
 * in-flight partial pinned underneath them.
 *
 * Keyword flagging happens at render time rather than in the reducer, because
 * the keyword list is user-editable: recomputing on render keeps the flags in
 * sync with the list without re-folding the whole event log.
 */

import { matchKeywords } from "../lib/insights/keywords";
import type { MeetingState, Utterance } from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

export type TranscriptPaneProps = {
  /** Finalized utterances, oldest first. */
  utterances: Utterance[];
  /** The in-flight (non-final) transcript, if any. */
  partial: MeetingState["partial"];
  /** Literal keywords to flag; matching is case-insensitive. */
  keywords: string[];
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
  const remainder = total % 60;

  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

/** Display name for a participant; platforms omit the name surprisingly often. */
function speakerName(participant: Participant): string {
  const name = participant.name?.trim();
  return name !== undefined && name !== "" ? name : `Speaker ${participant.id}`;
}

function SpeakerLine({
  participant,
  timestamp,
}: {
  participant: Participant;
  timestamp?: number;
}) {
  return (
    <div className="flex items-baseline gap-2 text-xs">
      <span className="font-medium text-zinc-700 dark:text-zinc-200">
        {speakerName(participant)}
      </span>
      {timestamp === undefined ? null : (
        <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
          {formatTimestamp(timestamp)}
        </span>
      )}
    </div>
  );
}

export function TranscriptPane({
  utterances,
  partial,
  keywords,
}: TranscriptPaneProps) {
  const isEmpty = utterances.length === 0 && partial === null;

  return (
    <section
      aria-label="Live transcript"
      className="flex h-full min-h-0 flex-col rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
        Transcript
      </h2>

      {isEmpty ? (
        <p
          data-testid="transcript-empty"
          className="px-4 py-8 text-center text-sm text-zinc-500 dark:text-zinc-400"
        >
          Waiting for the meeting to start&hellip;
        </p>
      ) : null}

      <ol
        data-testid="transcript-list"
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
      >
        {utterances.map((utterance) => {
          const matched = matchKeywords(utterance.text, keywords);
          const highlighted = matched.length > 0;

          return (
            <li
              key={utterance.id}
              data-utterance-id={utterance.id}
              data-testid={highlighted ? "utterance-highlight" : "utterance"}
              className={`mb-2 rounded-md px-2 py-1.5 ${
                highlighted
                  ? "bg-amber-50 ring-1 ring-amber-300 dark:bg-amber-950/40 dark:ring-amber-700"
                  : ""
              }`}
            >
              <SpeakerLine
                participant={utterance.participant}
                timestamp={utterance.start}
              />
              <p className="text-sm text-zinc-800 dark:text-zinc-200">
                {utterance.text}
              </p>
            </li>
          );
        })}

        {partial === null ? null : (
          // Dimmed and italic: an interim result may still change, and must
          // never read as something that was actually said.
          <li
            data-testid="partial-utterance"
            className="mb-2 rounded-md px-2 py-1.5 italic opacity-60"
          >
            <SpeakerLine participant={partial.participant} />
            <p className="text-sm text-zinc-800 dark:text-zinc-200">
              {partial.text}
            </p>
          </li>
        )}
      </ol>
    </section>
  );
}
