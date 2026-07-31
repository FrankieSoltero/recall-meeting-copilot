/**
 * Assembles a self-contained meeting report from the folded `MeetingState`.
 *
 * THE EXTENSION SEAM for taking a meeting out of this app. `buildMeetingReport`
 * is pure — no I/O, no DOM, no clock, no model — so the same call that backs the
 * in-browser download works unchanged server-side, in a queue worker, or as the
 * prompt-assembly step in front of someone's own LLM. Everything downstream of
 * it (`renderReportMarkdown`, `JSON.stringify`) is a formatting choice layered
 * on this one structure.
 *
 * It reads ONLY state that the browser already holds, which is why export needs
 * no API route and works identically for a live call, a finished call and a
 * replay session.
 *
 * DRIFT IS THE RISK THIS MODULE IS DESIGNED AGAINST. A report that disagrees
 * with the screen it was exported from is worse than no report, so every number
 * and every string here comes from the same helper the UI renders with:
 * `talkShares` and `elapsedSeconds` for the stats, `matchKeywords` for the
 * flags, `formatTimestamp` for the timecodes, `speakerName` for the names.
 * Nothing is recomputed locally.
 */

import { matchKeywords } from "../insights/keywords";
import { formatTimestamp, speakerName } from "./format";
import { elapsedSeconds, talkShares } from "./metrics";
import type { MeetingState, Utterance } from "./types";

/** One speaker's contribution, matching the on-screen talk-time meter exactly. */
export type ReportSpeaker = {
  participantId: number;
  /** Display name, or `Speaker <id>` when the platform sent none. */
  name: string;
  isHost: boolean | null;
  utteranceCount: number;
  talkTimeSeconds: number;
  /** Integer percent; the set sums to 100, or to 0 before anyone speaks. */
  sharePercent: number;
};

/** One finalized transcript segment, pre-rendered for a reader. */
export type ReportLine = {
  id: string;
  participantId: number;
  speaker: string;
  text: string;
  /** Seconds from recording start. */
  start: number;
  /** `m:ss`, floored — the same rendering the on-screen transcript uses. */
  timecode: string;
  /** Keywords this line matched, in the caller's order; empty when unflagged. */
  keywords: string[];
};

/** Every line that mentioned one term. */
export type ReportKeywordGroup = {
  keyword: string;
  hits: ReportLine[];
};

/** One meeting-chat message. */
export type ReportChatMessage = {
  participantId: number;
  speaker: string;
  message: string;
  /** Seconds from recording start. */
  relativeTs: number;
  /** `m:ss`, floored. */
  timecode: string;
};

/**
 * The whole meeting, in one plain-data object.
 *
 * Deliberately JSON-safe end to end (no `Date`, no `Map`, no `undefined`), so
 * the JSON export is `JSON.stringify(report)` with no separate wire format that
 * could drift from this one.
 */
export type MeetingReport = {
  /** `state.botId`, or `"unknown"` when no status has been seen yet. */
  botId: string;
  /** `YYYY-MM-DD` of the first status; `null` before any status arrives. */
  date: string | null;
  /** ISO-8601 wall clock of the first status; `null` before any arrives. */
  startedAt: string | null;
  /** ISO-8601 wall clock of the last status, but only once the call has ended. */
  endedAt: string | null;
  ended: boolean;
  /** Seconds of meeting the data reaches — the vitals strip's "elapsed". */
  durationSeconds: number;
  participantCount: number;
  utteranceCount: number;
  /** Total (keyword, utterance) matches — the vitals strip's "flags". */
  flagCount: number;
  /** The list this report was categorised with, so a consumer knows the rule. */
  keywords: string[];
  speakers: ReportSpeaker[];
  keywordGroups: ReportKeywordGroup[];
  chat: ReportChatMessage[];
  transcript: ReportLine[];
  /**
   * `true` when a non-final utterance was open at export time. The partial is
   * NOT in `transcript` — an in-flight fragment is not a transcript line — so
   * this flag is how a consumer knows the export cut mid-sentence.
   */
  partialInFlight: boolean;
};

/**
 * Sort key for a transcript line.
 *
 * Timestamps come off the transport, and a single `NaN` in a comparator
 * corrupts the order of the whole list — a far worse failure than one line
 * shown at 0:00. Mirrors `MeetingTimeline.safeTime`, which is what puts the
 * exported transcript in the same order as the on-screen one.
 */
function safeTime(seconds: number): number {
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
}

/** Renders one utterance as a report line, flagged against `keywords`. */
function toLine(utterance: Utterance, keywords: string[]): ReportLine {
  return {
    id: utterance.id,
    participantId: utterance.participant.id,
    speaker: speakerName(utterance.participant),
    text: utterance.text,
    start: utterance.start,
    timecode: formatTimestamp(utterance.start),
    keywords: matchKeywords(utterance.text, keywords),
  };
}

/**
 * Per-speaker stats: talk time and share from `talkShares` (so the report and
 * the meter can never disagree), utterance counts tallied here because the
 * meter has no use for them.
 *
 * Ordered loudest first, like the meter — the point of the section is who
 * dominated, and a reader should not have to sort a table by eye.
 */
function toSpeakers(state: MeetingState): ReportSpeaker[] {
  const counts = new Map<number, number>();

  for (const utterance of state.utterances) {
    const id = utterance.participant.id;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  return talkShares(state.participants, state.talkTimeSeconds, state.utterances)
    .map((share) => ({
      participantId: share.participant.id,
      name: speakerName(share.participant),
      isHost: share.participant.isHost,
      utteranceCount: counts.get(share.participant.id) ?? 0,
      talkTimeSeconds: share.seconds,
      sharePercent: share.percent,
    }))
    .sort((a, b) => b.talkTimeSeconds - a.talkTimeSeconds);
}

/**
 * Keyword hits, grouped by term in the caller's keyword order.
 *
 * A line mentioning two flagged terms appears under BOTH, matching the on-screen
 * flags panel: the section is read as "what was said about X", so each term owns
 * its own list rather than lines being collapsed into multi-tag rows.
 *
 * Terms that matched nothing are omitted — the full list is on the report as
 * `keywords`, so "searched for, found none" is still answerable without paying
 * for an empty heading per unused term.
 */
function toKeywordGroups(
  transcript: ReportLine[],
  keywords: string[],
): ReportKeywordGroup[] {
  const groups: ReportKeywordGroup[] = [];

  for (const keyword of keywords) {
    const hits = transcript.filter((line) => line.keywords.includes(keyword));

    if (hits.length > 0) groups.push({ keyword, hits });
  }

  return groups;
}

/**
 * Builds the report.
 *
 * @param state    The folded meeting; never mutated.
 * @param keywords The list active at export time — pass the SAME array the UI
 *                 is rendering with, or the export will categorise differently
 *                 from the screen it came from.
 */
export function buildMeetingReport(
  state: MeetingState,
  keywords: string[],
): MeetingReport {
  const transcript = state.utterances
    .map((utterance) => toLine(utterance, keywords))
    // Stable sort on a normalised key: same order as the live timeline, which
    // also sorts by time rather than trusting webhook arrival order.
    .sort((a, b) => safeTime(a.start) - safeTime(b.start));

  const first = state.statuses[0];
  const last = state.statuses[state.statuses.length - 1];
  const speakers = toSpeakers(state);

  return {
    botId: state.botId ?? "unknown",
    // Sliced, not parsed: `updatedAt` is ISO-8601 UTC with fixed-width fields,
    // and `new Date(...)` would drag the exporter's local timezone into a pure
    // function — shifting the reported date by a day for anyone west of UTC.
    date: first?.updatedAt.slice(0, 10) ?? null,
    startedAt: first?.updatedAt ?? null,
    // Only meaningful once the call is over; before that the newest status is
    // just "the last thing that happened", not an end time.
    endedAt: state.ended ? (last?.updatedAt ?? null) : null,
    ended: state.ended,
    durationSeconds: elapsedSeconds(state),
    participantCount: speakers.length,
    utteranceCount: state.utterances.length,
    flagCount: transcript.reduce((total, line) => total + line.keywords.length, 0),
    // Copied: the caller's array is React state that keeps changing, and a
    // report is a snapshot of the moment it was taken.
    keywords: [...keywords],
    speakers,
    keywordGroups: toKeywordGroups(transcript, keywords),
    chat: state.chat.map((message) => ({
      participantId: message.participant.id,
      speaker: speakerName(message.participant),
      message: message.message,
      relativeTs: message.relativeTs,
      timecode: formatTimestamp(message.relativeTs),
    })),
    transcript,
    partialInFlight: state.partial !== null,
  };
}
