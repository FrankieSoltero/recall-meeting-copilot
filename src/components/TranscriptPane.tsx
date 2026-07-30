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
import { formatTimestamp, speakerName } from "../lib/meeting/format";
import { speakerColorVar } from "../lib/meeting/speaker-color";
import type { MeetingState, Utterance } from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

/** A faint wash used to lift a flagged utterance off the surface. */
const FLAG_WASH = "color-mix(in oklab, var(--color-flag) 10%, transparent)";

export type TranscriptPaneProps = {
  /** Finalized utterances, oldest first. */
  utterances: Utterance[];
  /** The in-flight (non-final) transcript, if any. */
  partial: MeetingState["partial"];
  /** Literal keywords to flag; matching is case-insensitive. */
  keywords: string[];
};

function SpeakerLine({
  participant,
  timestamp,
}: {
  participant: Participant;
  timestamp?: number;
}) {
  return (
    <div className="flex items-baseline gap-2 text-xs">
      {/* Identity is carried by the speaker's own token, never a literal hue,
          so the same person is the same colour in every pane. */}
      <span
        aria-hidden="true"
        style={{ backgroundColor: speakerColorVar(participant.id) }}
        className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
      />
      <span className="font-medium text-ink">{speakerName(participant)}</span>
      {timestamp === undefined ? null : (
        <span className="font-mono text-[11px] text-ink-2">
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
      className="flex h-full min-h-0 flex-col rounded-[7px] border border-edge bg-panel"
    >
      <h2 className="border-b border-edge px-4 py-2.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
        Transcript
      </h2>

      {isEmpty ? (
        <p
          data-testid="transcript-empty"
          className="px-4 py-8 text-center text-sm text-ink-2"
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
              // A flag is semantic, so it is the ONE thing allowed to use the
              // flag token: a wash plus a left rule, no ring, no second hue.
              style={
                highlighted
                  ? {
                      backgroundColor: FLAG_WASH,
                      borderColor: "var(--color-flag)",
                    }
                  : undefined
              }
              className={`mb-2 rounded-[5px] px-2 py-1.5 ${
                highlighted ? "border-l-2" : ""
              }`}
            >
              <SpeakerLine
                participant={utterance.participant}
                timestamp={utterance.start}
              />
              <p className="text-sm break-words text-ink">{utterance.text}</p>
            </li>
          );
        })}

        {partial === null ? null : (
          // Dimmed and italic: an interim result may still change, and must
          // never read as something that was actually said.
          <li
            data-testid="partial-utterance"
            className="mb-2 rounded-[5px] px-2 py-1.5 italic opacity-60"
          >
            <SpeakerLine participant={partial.participant} />
            <p className="text-sm break-words text-ink">{partial.text}</p>
          </li>
        )}
      </ol>
    </section>
  );
}
