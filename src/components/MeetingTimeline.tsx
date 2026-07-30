"use client";

/**
 * Meeting timeline: one shared vertical time axis that everything plots against.
 *
 * The panes that came before this one each showed a single stream — transcript,
 * chat, joins/leaves — in its own box, which meant the reader had to correlate
 * three separately-scrolling lists by eye to answer the question a meeting
 * review actually asks: *what happened at the same moment?* This component
 * merges those streams into one chronological column so the answer is spatial.
 *
 * Everything a row paints resolves to a design token (`speakerColorVar`, or a
 * `--color-*` custom property). No component-level colour literals — the palette
 * stays swappable from `globals.css` alone.
 */

import { useMemo } from "react";

import { matchKeywords } from "../lib/insights/keywords";
import { formatTimestamp, speakerName } from "../lib/meeting/format";
import { speakerColorVar } from "../lib/meeting/speaker-color";
import type {
  ChatMessage,
  MeetingState,
  Utterance,
} from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

export type MeetingTimelineProps = {
  /** The derived meeting state; every stream on the axis comes from here. */
  state: MeetingState;
  /** Literal keywords to flag; matching is case-insensitive. */
  keywords: string[];
};

/* -------------------------------------------------------------------------- */
/* Entry derivation                                                           */
/* -------------------------------------------------------------------------- */

type TimelineEntry =
  | { kind: "speech"; time: number; key: string; utterance: Utterance }
  | { kind: "chat"; time: number; key: string; message: ChatMessage }
  | {
      kind: "presence";
      time: number;
      key: string;
      participant: Participant;
      action: "join" | "leave";
    };

/**
 * Tie-break order for entries sharing a timestamp.
 *
 * Speech first because it is what the reader came for; chat next as the
 * commentary on it; presence last because a join/leave is context around the
 * conversation rather than part of it. Any total order would render, but it has
 * to be a *fixed* one — otherwise the same meeting reorders itself between
 * renders and the axis stops being trustworthy.
 */
const KIND_RANK: Record<TimelineEntry["kind"], number> = {
  speech: 0,
  chat: 1,
  presence: 2,
};

/**
 * Timestamps arrive from the transport, so they are normalised before they are
 * sorted on: a single `NaN` in a comparator corrupts the order of the whole
 * list, which is a far worse failure than one event shown at 0:00.
 */
function safeTime(seconds: number): number {
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

/**
 * Flattens the state's three streams into one ascending list.
 *
 * Entries are pushed stream by stream and then sorted by `(time, kind rank)`
 * only — `Array.prototype.sort` is stable (guaranteed since ES2019), so two
 * entries of the same kind at the same time keep their source order, which for
 * utterances and chat is arrival order.
 */
function buildEntries(state: MeetingState): TimelineEntry[] {
  const entries: TimelineEntry[] = [];

  for (const utterance of state.utterances) {
    entries.push({
      kind: "speech",
      time: safeTime(utterance.start),
      key: `speech-${utterance.id}`,
      utterance,
    });
  }

  state.chat.forEach((message, index) => {
    entries.push({
      kind: "chat",
      time: safeTime(message.relativeTs),
      // Chat carries no id, and the same speaker can repeat a message within
      // the same second, so the source index is part of the key by necessity.
      key: `chat-${message.participant.id}-${message.relativeTs}-${index}`,
      message,
    });
  });

  for (const activity of state.participants) {
    activity.events.forEach((event, index) => {
      entries.push({
        kind: "presence",
        time: safeTime(event.relativeTs),
        key: `presence-${activity.participant.id}-${event.action}-${event.relativeTs}-${index}`,
        participant: activity.participant,
        action: event.action,
      });
    });
  }

  return entries.sort(
    (a, b) => a.time - b.time || KIND_RANK[a.kind] - KIND_RANK[b.kind],
  );
}

/* -------------------------------------------------------------------------- */
/* Inline keyword marking                                                     */
/* -------------------------------------------------------------------------- */

/** Characters that carry meaning inside a RegExp and must be neutralised. */
const REGEX_METACHARACTERS = /[.*+?^${}()|[\]\\]/g;

function escapeForRegExp(value: string): string {
  return value.replace(REGEX_METACHARACTERS, "\\$&");
}

/**
 * Builds the matcher that locates the already-matched keywords *inside* the
 * text so they can be marked in place.
 *
 * `matchKeywords` answers "which keywords are present"; rendering additionally
 * needs "where", which means a second, global pass. The boundary lookarounds
 * mirror `src/lib/insights/keywords.ts` deliberately — a laxer pattern here
 * would mark a substring the flag itself did not match on. Longest alternative
 * first, so `"action item"` wins over a hypothetical `"action"`.
 */
function buildMarker(matched: string[]): RegExp | null {
  if (matched.length === 0) return null;

  const alternatives = [...matched]
    .sort((a, b) => b.length - a.length)
    .map(escapeForRegExp)
    .join("|");

  return new RegExp(`(?<!\\w)(?:${alternatives})(?!\\w)`, "gi");
}

type Segment = { text: string; marked: boolean };

/** Splits text into plain and to-be-marked runs, preserving every character. */
function segmentText(text: string, matched: string[]): Segment[] {
  const marker = buildMarker(matched);
  if (marker === null) return [{ text, marked: false }];

  const segments: Segment[] = [];
  let cursor = 0;

  for (const match of text.matchAll(marker)) {
    const index = match.index ?? 0;

    if (index > cursor) {
      segments.push({ text: text.slice(cursor, index), marked: false });
    }

    segments.push({ text: match[0], marked: true });
    cursor = index + match[0].length;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), marked: false });
  }

  return segments;
}

/* -------------------------------------------------------------------------- */
/* Axis node                                                                  */
/* -------------------------------------------------------------------------- */

/** What a node's shape and colour encode. */
type NodeKind = "speech" | "keyword" | "chat" | "join" | "leave" | "partial";

/** Shape per node kind — the encoding a reader learns once and reuses. */
const NODE_SHAPE: Record<NodeKind, string> = {
  speech: "h-2.5 w-2.5 rounded-[2px]",
  keyword: "h-2.5 w-2.5 rounded-full",
  chat: "h-2 w-2 rotate-45 rounded-[1px]",
  join: "h-2 w-2 rounded-full",
  leave: "h-2 w-2 rounded-full",
  partial: "h-2.5 w-2.5 rounded-[2px] animate-pulse",
};

function AxisNode({ kind, color }: { kind: NodeKind; color: string }) {
  return (
    <span aria-hidden="true" className="relative flex justify-center">
      {/* The axis itself: one continuous rule the nodes sit on. */}
      <span className="absolute inset-y-0 w-px bg-grid" />
      <span
        data-testid="timeline-node"
        data-node-kind={kind}
        // The colour is a `var()` reference rather than a value so the node
        // follows the palette (and light/dark) without the component knowing
        // a single hex.
        style={{ backgroundColor: color }}
        className={`relative mt-[0.35rem] shrink-0 ${NODE_SHAPE[kind]}`}
      />
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Rows                                                                       */
/* -------------------------------------------------------------------------- */

/** A faint wash used to lift a flagged row off the surface. */
const FLAG_WASH = "color-mix(in oklab, var(--color-flag) 10%, transparent)";

/** Monospaced, right-aligned: the timecodes must form a readable ruler. */
const TIMECODE_CLASS =
  "pt-0.5 text-right font-mono text-[11px] tabular-nums text-ink-2";

function TimelineRow({
  time,
  kind,
  nodeKind,
  nodeColor,
  participantId,
  flagged = false,
  inProgress = false,
  children,
}: {
  /** Seconds from recording start, or `null` for the live partial. */
  time: number | null;
  kind: "speech" | "chat" | "presence" | "partial";
  nodeKind: NodeKind;
  nodeColor: string;
  participantId: number;
  flagged?: boolean;
  inProgress?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li
      data-testid="timeline-row"
      data-kind={kind}
      data-node-kind={nodeKind}
      data-flagged={flagged ? "true" : "false"}
      data-participant-id={participantId}
      {...(time === null ? {} : { "data-time": String(time) })}
      {...(inProgress ? { "data-in-progress": "true" } : {})}
      className="grid grid-cols-[3rem_1rem_1fr] gap-x-3"
    >
      {/* The `timeline-time` id means "an m:ss timecode"; the live partial has
          no moment to stamp, so it gets a label instead of a fake one. */}
      {time === null ? (
        <span className={TIMECODE_CLASS}>live</span>
      ) : (
        <span data-testid="timeline-time" className={TIMECODE_CLASS}>
          {formatTimestamp(time)}
        </span>
      )}

      <AxisNode kind={nodeKind} color={nodeColor} />

      <div
        style={flagged ? { backgroundColor: FLAG_WASH } : undefined}
        className={`min-w-0 pb-3 ${flagged ? "-mx-2 rounded-md px-2 py-1" : ""}`}
      >
        {children}
      </div>
    </li>
  );
}

function SpeakerLabel({ participant }: { participant: Participant }) {
  return (
    <span className="text-xs font-medium text-ink">
      {speakerName(participant)}
    </span>
  );
}

function SpeechRow({
  utterance,
  keywords,
}: {
  utterance: Utterance;
  keywords: string[];
}) {
  const matched = matchKeywords(utterance.text, keywords);
  const flagged = matched.length > 0;

  return (
    <TimelineRow
      time={safeTime(utterance.start)}
      kind="speech"
      nodeKind={flagged ? "keyword" : "speech"}
      nodeColor={
        flagged
          ? "var(--color-flag)"
          : speakerColorVar(utterance.participant.id)
      }
      participantId={utterance.participant.id}
      flagged={flagged}
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <SpeakerLabel participant={utterance.participant} />
        {flagged ? (
          <span
            data-testid="timeline-flag-label"
            style={{ color: "var(--color-flag)" }}
            className="font-mono text-[10px] tracking-wide uppercase"
          >
            {matched.join(" · ")}
          </span>
        ) : null}
      </div>

      <p className="text-sm break-words text-ink">
        {segmentText(utterance.text, matched).map((segment, index) =>
          segment.marked ? (
            <mark
              // Segments are positional by construction, so the index is the
              // only stable identity they have.
              key={index}
              data-testid="keyword-mark"
              style={{ color: "var(--color-flag)" }}
              className="bg-transparent font-medium"
            >
              {segment.text}
            </mark>
          ) : (
            <span key={index}>{segment.text}</span>
          ),
        )}
      </p>
    </TimelineRow>
  );
}

function ChatRow({ message }: { message: ChatMessage }) {
  return (
    <TimelineRow
      time={safeTime(message.relativeTs)}
      kind="chat"
      nodeKind="chat"
      nodeColor={speakerColorVar(message.participant.id)}
      participantId={message.participant.id}
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <SpeakerLabel participant={message.participant} />
        <span className="font-mono text-[10px] tracking-wide text-ink-2 uppercase">
          chat
        </span>
      </div>
      <p className="text-sm break-words text-ink-2">{message.message}</p>
    </TimelineRow>
  );
}

function PresenceRow({
  participant,
  action,
  time,
}: {
  participant: Participant;
  action: "join" | "leave";
  time: number;
}) {
  return (
    <TimelineRow
      time={time}
      kind="presence"
      nodeKind={action}
      nodeColor={
        action === "join" ? "var(--color-live)" : "var(--color-ink-2)"
      }
      participantId={participant.id}
    >
      <p className="text-xs text-ink-2">
        <SpeakerLabel participant={participant} />{" "}
        {action === "join" ? "joined" : "left"} the meeting
      </p>
    </TimelineRow>
  );
}

function PartialRow({
  partial,
}: {
  partial: NonNullable<MeetingState["partial"]>;
}) {
  return (
    <TimelineRow
      time={null}
      kind="partial"
      nodeKind="partial"
      nodeColor={speakerColorVar(partial.participant.id)}
      participantId={partial.participant.id}
      inProgress
    >
      {/* Dimmed and italic: an interim result may still change, and must never
          read as something that was definitely said. */}
      <div className="italic opacity-60">
        <SpeakerLabel participant={partial.participant} />
        <p aria-live="polite" className="text-sm break-words text-ink">
          {partial.text}
        </p>
      </div>
    </TimelineRow>
  );
}

/* -------------------------------------------------------------------------- */
/* Component                                                                  */
/* -------------------------------------------------------------------------- */

export function MeetingTimeline({ state, keywords }: MeetingTimelineProps) {
  const entries = useMemo(() => buildEntries(state), [state]);
  const isEmpty = entries.length === 0 && state.partial === null;

  return (
    <section
      aria-label="Meeting timeline"
      className="flex h-full min-h-0 flex-col rounded-lg border border-grid bg-panel"
    >
      <h2 className="border-b border-grid px-4 py-3 text-sm font-semibold text-ink">
        Timeline
      </h2>

      {isEmpty ? (
        <p
          data-testid="timeline-empty"
          className="px-4 py-8 text-center text-sm text-ink-2"
        >
          Nothing on the timeline yet&hellip;
        </p>
      ) : (
        <ol
          data-testid="timeline-list"
          className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
        >
          {entries.map((entry) => {
            if (entry.kind === "speech") {
              return (
                <SpeechRow
                  key={entry.key}
                  utterance={entry.utterance}
                  keywords={keywords}
                />
              );
            }

            if (entry.kind === "chat") {
              return <ChatRow key={entry.key} message={entry.message} />;
            }

            return (
              <PresenceRow
                key={entry.key}
                participant={entry.participant}
                action={entry.action}
                time={entry.time}
              />
            );
          })}

          {state.partial === null ? null : (
            <PartialRow partial={state.partial} />
          )}
        </ol>
      )}
    </section>
  );
}
