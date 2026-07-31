// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type {
  ChatMessage,
  MeetingState,
  ParticipantActivity,
  Utterance,
} from "../lib/meeting/types";
import { initialState } from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";
import { MeetingTimeline } from "./MeetingTimeline";

const ADA: Participant = { id: 1, name: "Ada", isHost: true };
const GRACE: Participant = { id: 2, name: "Grace", isHost: false };

const KEYWORDS = ["blocker", "action item"];

function utterance(
  participant: Participant,
  text: string,
  start: number,
): Utterance {
  return {
    id: `${participant.id}-${start}`,
    participant,
    text,
    start,
    end: start + 3,
  };
}

function chat(
  participant: Participant,
  message: string,
  relativeTs: number,
): ChatMessage {
  return { participant, message, relativeTs };
}

function presence(
  participant: Participant,
  events: ParticipantActivity["events"],
): ParticipantActivity {
  return { participant, events };
}

function stateWith(overrides: Partial<MeetingState>): MeetingState {
  return { ...initialState, ...overrides };
}

/** Every row's `data-kind`, in render order. */
function renderedKinds(): string[] {
  return screen
    .getAllByTestId("timeline-row")
    .map((row) => row.getAttribute("data-kind") ?? "");
}

describe("MeetingTimeline", () => {
  it("merges utterances, chat and presence events into one ascending time axis", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          utterances: [utterance(ADA, "midway remark", 10)],
          chat: [chat(GRACE, "here is the deck", 5)],
          participants: [
            presence(ADA, [
              { action: "join", relativeTs: 0 },
              { action: "leave", relativeTs: 30 },
            ]),
          ],
        })}
        keywords={KEYWORDS}
      />,
    );

    const rows = screen.getAllByTestId("timeline-row");

    expect(rows.map((row) => row.getAttribute("data-time"))).toEqual([
      "0",
      "5",
      "10",
      "30",
    ]);
    expect(renderedKinds()).toEqual(["presence", "chat", "speech", "presence"]);
  });

  it("breaks ties as speech, then chat, then presence", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          utterances: [utterance(ADA, "simultaneous speech", 20)],
          chat: [chat(GRACE, "simultaneous chat", 20)],
          participants: [presence(GRACE, [{ action: "leave", relativeTs: 20 }])],
        })}
        keywords={KEYWORDS}
      />,
    );

    expect(renderedKinds()).toEqual(["speech", "chat", "presence"]);
  });

  it("renders each row's timecode as m:ss", () => {
    render(
      <MeetingTimeline
        state={stateWith({ utterances: [utterance(ADA, "one minute in", 65)] })}
        keywords={KEYWORDS}
      />,
    );

    expect(screen.getByTestId("timeline-time").textContent).toBe("1:05");
  });

  it("flags an utterance that matches a keyword and marks the term inline", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          utterances: [utterance(ADA, "the deploy is a blocker for us", 12)],
        })}
        keywords={KEYWORDS}
      />,
    );

    const row = screen.getByTestId("timeline-row");

    expect(row.getAttribute("data-flagged")).toBe("true");
    expect(row.getAttribute("data-node-kind")).toBe("keyword");

    const mark = screen.getByTestId("keyword-mark");
    expect(mark.tagName).toBe("MARK");
    expect(mark.textContent).toBe("blocker");
    // The surrounding words survive the split — marking must not eat text.
    expect(row.textContent).toContain("the deploy is a blocker for us");
  });

  it("leaves an utterance with no keyword match unflagged and unmarked", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          utterances: [utterance(ADA, "good morning everyone", 3)],
        })}
        keywords={KEYWORDS}
      />,
    );

    const row = screen.getByTestId("timeline-row");

    expect(row.getAttribute("data-flagged")).toBe("false");
    expect(row.getAttribute("data-node-kind")).toBe("speech");
    expect(screen.queryByTestId("keyword-mark")).toBeNull();
  });

  it("gives two participants different speaker colour tokens", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          utterances: [
            utterance(ADA, "first speaker", 1),
            utterance(GRACE, "second speaker", 2),
          ],
        })}
        keywords={KEYWORDS}
      />,
    );

    const colors = screen
      .getAllByTestId("timeline-node")
      .map((node) => node.style.backgroundColor);

    expect(colors[0]).toMatch(/^var\(--color-speaker-\d\)$/);
    expect(colors[1]).toMatch(/^var\(--color-speaker-\d\)$/);
    expect(colors[0]).not.toBe(colors[1]);
  });

  it("renders a chat message with its sender and text", () => {
    render(
      <MeetingTimeline
        state={stateWith({ chat: [chat(GRACE, "thanks, looking now", 8)] })}
        keywords={KEYWORDS}
      />,
    );

    const row = screen.getByTestId("timeline-row");

    expect(row.getAttribute("data-kind")).toBe("chat");
    expect(row.textContent).toContain("Grace");
    expect(row.textContent).toContain("thanks, looking now");
  });

  it("renders a join as a system row naming the participant", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          participants: [
            presence(ADA, [
              { action: "join", relativeTs: 0 },
              { action: "leave", relativeTs: 90 },
            ]),
          ],
        })}
        keywords={KEYWORDS}
      />,
    );

    const rows = screen.getAllByTestId("timeline-row");

    expect(rows[0].getAttribute("data-node-kind")).toBe("join");
    expect(rows[0].textContent).toContain("Ada");
    expect(rows[0].textContent).toContain("joined");

    expect(rows[1].getAttribute("data-node-kind")).toBe("leave");
    expect(rows[1].textContent).toContain("Ada");
    expect(rows[1].textContent).toContain("left");
  });

  it("names a nameless participant by id rather than merging them", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          participants: [
            presence({ id: 7, name: null, isHost: false }, [
              { action: "join", relativeTs: 1 },
            ]),
            presence({ id: 8, name: null, isHost: false }, [
              { action: "join", relativeTs: 2 },
            ]),
          ],
        })}
        keywords={KEYWORDS}
      />,
    );

    expect(screen.getByText(/Speaker 7/)).toBeTruthy();
    expect(screen.getByText(/Speaker 8/)).toBeTruthy();
  });

  it("renders the live partial last, marked as in progress", () => {
    render(
      <MeetingTimeline
        state={stateWith({
          utterances: [utterance(ADA, "already said", 5)],
          chat: [chat(GRACE, "already typed", 60)],
          partial: { participant: GRACE, text: "still speaking" },
        })}
        keywords={KEYWORDS}
      />,
    );

    const rows = screen.getAllByTestId("timeline-row");
    const last = rows[rows.length - 1];

    expect(rows).toHaveLength(3);
    expect(last.getAttribute("data-kind")).toBe("partial");
    expect(last.getAttribute("data-in-progress")).toBe("true");
    expect(last.textContent).toContain("still speaking");
  });

  it("shows an empty state instead of crashing on an empty meeting", () => {
    render(<MeetingTimeline state={initialState} keywords={KEYWORDS} />);

    expect(screen.getByTestId("timeline-empty")).toBeTruthy();
    expect(screen.queryAllByTestId("timeline-row")).toHaveLength(0);
  });
});
