import { describe, expect, it } from "vitest";

import { renderReportMarkdown } from "./report-markdown";
import { buildMeetingReport } from "./report";
import { initialState } from "./types";
import type { MeetingState, Utterance } from "./types";

const ADA = { id: 1, name: "Ada", isHost: true };
const GRACE = { id: 2, name: "Grace", isHost: false };

function said(
  participant: { id: number; name: string | null; isHost: boolean | null },
  text: string,
  start: number,
  end: number,
): Utterance {
  return { id: `${participant.id}-${start}`, participant, text, start, end };
}

function stateWith(partial: Partial<MeetingState>): MeetingState {
  return { ...initialState, ...partial };
}

function sampleState(): MeetingState {
  return stateWith({
    botId: "bot_abc",
    statuses: [
      { code: "joining_call", subCode: null, updatedAt: "2026-07-31T18:04:00Z" },
      { code: "done", subCode: null, updatedAt: "2026-07-31T18:12:30Z" },
    ],
    ended: true,
    utterances: [
      said(ADA, "welcome everyone", 0, 6),
      said(GRACE, "the pricing is a blocker for us", 30, 34),
    ],
    participants: [
      { participant: ADA, events: [{ action: "join", relativeTs: 0 }] },
      { participant: GRACE, events: [{ action: "join", relativeTs: 2 }] },
    ],
    chat: [{ participant: GRACE, message: "sharing the deck", relativeTs: 35 }],
    talkTimeSeconds: { 1: 6, 2: 4 },
  });
}

const KEYWORDS = ["pricing", "blocker"];

/** Renders the sample meeting; the common case for structural assertions. */
function renderSample(): string {
  return renderReportMarkdown(buildMeetingReport(sampleState(), KEYWORDS));
}

describe("renderReportMarkdown", () => {
  it("opens with a single H1 title", () => {
    expect(renderSample().split("\n")[0]).toBe("# Meeting report");
  });

  it("keeps the section order stable", () => {
    const headings = renderSample()
      .split("\n")
      .filter((line) => line.startsWith("## "));

    expect(headings).toEqual([
      "## Speakers",
      "## Keyword hits",
      "## Chat",
      "## Transcript",
    ]);
  });

  it("states the header facts", () => {
    const markdown = renderSample();

    // A code span, not escaped prose: `bot\_abc` reads as a bug in line one.
    expect(markdown).toContain("- **Bot:** `bot_abc`");
    expect(markdown).toContain("- **Date:** 2026-07-31");
    expect(markdown).toContain("- **Started:** 2026-07-31T18:04:00Z");
    expect(markdown).toContain("- **Ended:** 2026-07-31T18:12:30Z");
    // The chat line at 0:35 outlives the last utterance, which ends at 0:34.
    expect(markdown).toContain("- **Duration:** 0:35");
    expect(markdown).toContain("- **Participants:** 2");
    expect(markdown).toContain("- **Utterances:** 2");
    expect(markdown).toContain("- **Keywords:** pricing, blocker");
  });

  it("says a running meeting is in progress rather than inventing an end", () => {
    const state = stateWith({
      botId: "bot_abc",
      statuses: [
        {
          code: "in_call_recording",
          subCode: null,
          updatedAt: "2026-07-31T18:04:00Z",
        },
      ],
    });

    expect(renderReportMarkdown(buildMeetingReport(state, KEYWORDS))).toContain(
      "- **Ended:** in progress",
    );
  });

  it("reports unknown header facts as unknown", () => {
    const markdown = renderReportMarkdown(
      buildMeetingReport(initialState, KEYWORDS),
    );

    expect(markdown).toContain("- **Bot:** `unknown`");
    expect(markdown).toContain("- **Date:** unknown");
    expect(markdown).toContain("- **Started:** unknown");
  });

  it("notes an export taken mid-sentence", () => {
    const running = stateWith({
      ...sampleState(),
      partial: { participant: ADA, text: "and one more thing" },
    });

    const markdown = renderReportMarkdown(
      buildMeetingReport(running, KEYWORDS),
    );

    expect(markdown).toContain("mid-sentence");
    expect(markdown).not.toContain("and one more thing");
  });

  it("omits the mid-sentence note when nothing was in flight", () => {
    expect(renderSample()).not.toContain("mid-sentence");
  });

  it("renders speaker stats as a table, loudest first", () => {
    const rows = renderSample()
      .split("\n")
      .filter((line) => line.startsWith("| "));

    expect(rows[0]).toBe("| Speaker | Utterances | Talk time | Share |");
    expect(rows[2]).toBe("| Ada | 1 | 0:06 | 60% |");
    expect(rows[3]).toBe("| Grace | 1 | 0:04 | 40% |");
  });

  it("groups keyword hits under a heading per term, with a count", () => {
    const markdown = renderSample();

    expect(markdown).toContain("### pricing (1)");
    expect(markdown).toContain("### blocker (1)");
    expect(markdown).toContain("- 0:30 Grace: the pricing is a blocker for us");
  });

  it("renders the chat log with timecodes", () => {
    expect(renderSample()).toContain("- 0:35 Grace: sharing the deck");
  });

  it("marks flagged transcript lines with their terms in bold brackets", () => {
    expect(renderSample()).toContain(
      "**[pricing, blocker]** 0:30 Grace: the pricing is a blocker for us",
    );
  });

  it("leaves unflagged transcript lines unmarked", () => {
    expect(renderSample()).toContain("0:00 Ada: welcome everyone");
    expect(renderSample()).not.toContain("**[]**");
  });

  it("uses floored m:ss timecodes, like the screen", () => {
    const state = stateWith({ utterances: [said(ADA, "hi", 92.7, 95)] });

    expect(renderReportMarkdown(buildMeetingReport(state, []))).toContain(
      "1:32 Ada: hi",
    );
  });

  it("separates transcript lines into their own paragraphs", () => {
    const markdown = renderSample();
    const transcript = markdown.slice(markdown.indexOf("## Transcript"));

    // Adjacent non-blank lines would fold into one Markdown paragraph, running
    // two speakers' turns together in every renderer.
    expect(transcript).toContain(
      "0:00 Ada: welcome everyone\n\n**[pricing, blocker]** 0:30 Grace:",
    );
  });

  it("ends with exactly one trailing newline", () => {
    const markdown = renderSample();

    expect(markdown.endsWith("\n")).toBe(true);
    expect(markdown.endsWith("\n\n")).toBe(false);
  });

  describe("empty meeting", () => {
    const markdown = renderReportMarkdown(
      buildMeetingReport(initialState, KEYWORDS),
    );

    it("still renders every section", () => {
      expect(markdown).toContain("## Speakers");
      expect(markdown).toContain("## Keyword hits");
      expect(markdown).toContain("## Chat");
      expect(markdown).toContain("## Transcript");
    });

    it("says so, per section, rather than leaving a blank document", () => {
      expect(markdown).toContain("_No participants recorded._");
      expect(markdown).toContain("_No keyword hits._");
      expect(markdown).toContain("_No chat messages._");
      expect(markdown).toContain("_No transcript captured._");
    });
  });

  describe("escaping transcript text", () => {
    /** Renders one utterance and returns the line it produced. */
    function lineFor(text: string, keywords: string[] = []): string {
      const state = stateWith({ utterances: [said(ADA, text, 0, 1)] });
      const markdown = renderReportMarkdown(
        buildMeetingReport(state, keywords),
      );

      return markdown
        .slice(markdown.indexOf("## Transcript"))
        .split("\n")
        .find((line) => line.includes("0:00 Ada:")) as string;
    }

    it("neutralises emphasis markers", () => {
      const line = lineFor("we need **bold** and _italic_ handled");

      expect(line).toContain("\\*\\*bold\\*\\*");
      expect(line).toContain("\\_italic\\_");
    });

    it("neutralises code spans", () => {
      expect(lineFor("run `rm -rf` carefully")).toContain("\\`rm -rf\\`");
    });

    it("neutralises table pipes", () => {
      expect(lineFor("choose a | b | c")).toContain("a \\| b \\| c");
    });

    it("neutralises link and raw-HTML syntax", () => {
      const line = lineFor("see [the doc](http://x) and <script>alert(1)</script>");

      expect(line).toContain("\\[the doc\\]");
      expect(line).toContain("\\<script\\>");
      expect(line).not.toContain("<script>");
    });

    it("escapes a backslash before it can escape something else", () => {
      // A naive escaper that handles `*` after `\` turns `\*` into `\\*`,
      // which renders as a literal backslash followed by live emphasis.
      expect(lineFor("a \\* b")).toContain("a \\\\\\* b");
    });

    it("keeps a heading marker from ever reaching the start of a line", () => {
      const line = lineFor("# not a heading");

      expect(line.startsWith("#")).toBe(false);
      expect(line).toContain("# not a heading");
    });

    it("collapses newlines so text cannot open a new block", () => {
      const line = lineFor("first\n# second\n\n- third");

      expect(line).toBe("0:00 Ada: first # second - third");
    });

    it("escapes speaker names in the stats table", () => {
      const piped = { id: 3, name: "Bo | Corp", isHost: false };
      const state = stateWith({
        utterances: [said(piped, "hello", 0, 5)],
        talkTimeSeconds: { 3: 5 },
      });

      const row = renderReportMarkdown(buildMeetingReport(state, []))
        .split("\n")
        .find((line) => line.includes("Corp")) as string;

      // Four columns, not five: the name's pipe must not split the row.
      expect(row).toBe("| Bo \\| Corp | 1 | 0:05 | 100% |");
    });

    it("escapes keyword terms in their headings and in the header list", () => {
      const state = stateWith({
        utterances: [said(ADA, "the c*st is high", 0, 5)],
      });

      const markdown = renderReportMarkdown(
        buildMeetingReport(state, ["c*st"]),
      );

      expect(markdown).toContain("- **Keywords:** c\\*st");
      expect(markdown).toContain("### c\\*st (1)");
    });

    it("escapes chat messages", () => {
      const state = stateWith({
        chat: [{ participant: ADA, message: "look at **this**", relativeTs: 3 }],
      });

      expect(renderReportMarkdown(buildMeetingReport(state, []))).toContain(
        "- 0:03 Ada: look at \\*\\*this\\*\\*",
      );
    });

    it("leaves ordinary punctuation alone", () => {
      const line = lineFor("Yes — that's the Q4 (budget) plan, e.g. 15% up!");

      expect(line).toBe(
        "0:00 Ada: Yes — that's the Q4 (budget) plan, e.g. 15% up!",
      );
    });
  });
});
