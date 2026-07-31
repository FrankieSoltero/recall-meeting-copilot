/**
 * Renders a `MeetingReport` as Markdown. Pure string in, string out.
 *
 * The format target is "readable as plain text, correct when rendered". A
 * meeting report is usually opened in whatever the reader has — a terminal, a
 * Slack paste, a docs importer — so the document leans on headings, one table
 * and short lines rather than anything clever.
 *
 * ESCAPING IS THE WHOLE RISK HERE. Every string in the report is transcript
 * text, a display name, a chat message, or a user-typed keyword: all of it is
 * untrusted input that reaches a markup document. A participant who says "we
 * need **bold** numbers" or a name containing a pipe would otherwise corrupt the
 * document — silently, and in front of whoever the report was sent to. Nothing
 * user-derived is interpolated without going through `escapeText` first, and
 * the layout additionally guarantees such text never lands at the start of a
 * line, which is the only position where `#`, `-` and `>` are structural.
 */

import { formatDuration } from "./format";
import type {
  MeetingReport,
  ReportChatMessage,
  ReportLine,
  ReportSpeaker,
} from "./report";

/**
 * Characters that are active in GFM inline context.
 *
 * The backslash is FIRST in the class and the replacement re-emits the match,
 * so a literal `\` in the text is escaped in the same single pass as everything
 * else. Escaping it in a separate earlier pass is the classic double-escape bug:
 * the second pass would then escape the backslashes the first pass just added.
 *
 * Deliberately NOT included: `#`, `-`, `+`, `>` and digits-then-`.`, which are
 * block constructs and therefore only meaningful at the start of a line. This
 * renderer never places user text there (see `transcriptLine` and the list
 * prefixes), and escaping them anyway would litter ordinary speech —
 * "e.g. 15% up" — with backslashes in a document meant to be read raw.
 */
const MARKDOWN_ACTIVE = /[\\`*_[\]<>|~]/g;

/** Any run of whitespace, including the newlines that would open a new block. */
const WHITESPACE_RUN = /\s+/g;

/**
 * Makes arbitrary text safe to drop into a Markdown line.
 *
 * Newlines are collapsed rather than escaped: a transcript line is one line by
 * construction, and a stray newline in the middle of one would let the text
 * after it start a block — a heading, a list item, a table row — no amount of
 * inline escaping can prevent.
 */
export function escapeText(value: string): string {
  return value
    .replace(WHITESPACE_RUN, " ")
    .trim()
    .replace(MARKDOWN_ACTIVE, "\\$&");
}

/**
 * Renders an identifier as a code span.
 *
 * Bot ids are full of underscores (`bot_a1b2…`), and `escapeText` would render
 * one as `bot\_a1b2` — correct, but it reads as a bug in the very first line of
 * the report. Nothing inside a code span is active except the backtick, so a
 * value containing one falls back to plain escaping rather than growing a
 * fence-width algorithm for a case no Recall or replay id can produce.
 */
function codeSpan(value: string): string {
  const collapsed = value.replace(WHITESPACE_RUN, " ").trim();

  return collapsed.includes("`") ? escapeText(collapsed) : `\`${collapsed}\``;
}

/** `speaker: text`, the body shared by transcript lines and hit rows. */
function spokenBody(line: ReportLine): string {
  return `${line.timecode} ${escapeText(line.speaker)}: ${escapeText(line.text)}`;
}

/**
 * One transcript line, with its matched terms in bold brackets at line start.
 *
 * The marker leads rather than trails so the flags form a scannable left column
 * and stay greppable (`grep '\[blocker\]'`) without rendering the document. It
 * also means the line never begins with user-controlled text.
 */
function transcriptLine(line: ReportLine): string {
  const body = spokenBody(line);

  if (line.keywords.length === 0) return body;

  const terms = line.keywords.map(escapeText).join(", ");

  return `**[${terms}]** ${body}`;
}

/**
 * A section body, or an italic note when there is nothing to report.
 *
 * `separator` is the caller's, because the two list-shaped sections need
 * different ones: `- ` list items are a single block and join with one newline,
 * while transcript lines are separate paragraphs and need a blank line between
 * them or every renderer folds them into one.
 */
function sectionBody(
  rows: string[],
  emptyNote: string,
  separator = "\n",
): string {
  return rows.length === 0 ? `_${emptyNote}_` : rows.join(separator);
}

/** The metadata block under the title. */
function header(report: MeetingReport): string {
  const rows = [
    `- **Bot:** ${codeSpan(report.botId)}`,
    `- **Date:** ${report.date ?? "unknown"}`,
    `- **Started:** ${report.startedAt ?? "unknown"}`,
    `- **Ended:** ${report.endedAt ?? "in progress"}`,
    `- **Duration:** ${formatDuration(report.durationSeconds)}`,
    `- **Participants:** ${report.participantCount}`,
    `- **Utterances:** ${report.utteranceCount}`,
    `- **Keyword hits:** ${report.flagCount}`,
    `- **Keywords:** ${
      report.keywords.length === 0
        ? "none"
        : report.keywords.map(escapeText).join(", ")
    }`,
  ];

  // Stated up front rather than buried by the transcript: it changes how the
  // last line should be read, and the reader meets the header first.
  if (report.partialInFlight) {
    rows.push(
      "- **Note:** exported mid-sentence — an in-flight utterance was excluded.",
    );
  }

  return rows.join("\n");
}

/** One row of the speaker table. Pipes in names are escaped by `escapeText`. */
function speakerRow(speaker: ReportSpeaker): string {
  return `| ${escapeText(speaker.name)} | ${speaker.utteranceCount} | ${formatDuration(
    speaker.talkTimeSeconds,
  )} | ${speaker.sharePercent}% |`;
}

function speakersSection(report: MeetingReport): string {
  if (report.speakers.length === 0) return "_No participants recorded._";

  return [
    "| Speaker | Utterances | Talk time | Share |",
    "| --- | ---: | ---: | ---: |",
    ...report.speakers.map(speakerRow),
  ].join("\n");
}

function keywordSection(report: MeetingReport): string {
  if (report.keywordGroups.length === 0) return "_No keyword hits._";

  return report.keywordGroups
    .map((group) =>
      [
        `### ${escapeText(group.keyword)} (${group.hits.length})`,
        "",
        group.hits.map((hit) => `- ${spokenBody(hit)}`).join("\n"),
      ].join("\n"),
    )
    .join("\n\n");
}

function chatRow(message: ReportChatMessage): string {
  return `- ${message.timecode} ${escapeText(message.speaker)}: ${escapeText(
    message.message,
  )}`;
}

/**
 * Renders the report.
 *
 * Section order is fixed and matches the reading order of the app: who was
 * here and how much they talked, then what was flagged, then the side channel,
 * then the raw record. Summary before detail, so the first screen is useful.
 *
 * Transcript lines are separated by BLANK lines, not single newlines: adjacent
 * lines fold into one paragraph in every Markdown renderer, which would run
 * consecutive speakers' turns together into a wall of text.
 */
export function renderReportMarkdown(report: MeetingReport): string {
  const sections = [
    "# Meeting report",
    header(report),
    "## Speakers",
    speakersSection(report),
    "## Keyword hits",
    keywordSection(report),
    "## Chat",
    sectionBody(report.chat.map(chatRow), "No chat messages."),
    "## Transcript",
    sectionBody(
      report.transcript.map(transcriptLine),
      "No transcript captured.",
      "\n\n",
    ),
  ];

  // Blank line between every block, and exactly one trailing newline — the
  // POSIX convention, and what keeps a diff of two exports readable.
  return `${sections.join("\n\n")}\n`;
}
