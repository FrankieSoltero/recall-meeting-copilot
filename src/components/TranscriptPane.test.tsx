// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { MeetingState, Utterance } from "../lib/meeting/types";
import { TranscriptPane } from "./TranscriptPane";

function utterance(overrides: Partial<Utterance> = {}): Utterance {
  const start = overrides.start ?? 0;

  return {
    id: overrides.id ?? `1-${start}`,
    participant: overrides.participant ?? { id: 1, name: "Ada", isHost: true },
    text: overrides.text ?? "hello there",
    start,
    end: overrides.end ?? start + 2,
  };
}

const partial: MeetingState["partial"] = {
  participant: { id: 2, name: "Grace", isHost: false },
  text: "and one more thing",
};

describe("TranscriptPane", () => {
  it("renders speaker, m:ss timestamp and text for each utterance", () => {
    render(
      <TranscriptPane
        utterances={[
          utterance({ start: 7, text: "kicking off" }),
          utterance({
            id: "2-65",
            participant: { id: 2, name: "Grace", isHost: false },
            start: 65,
            text: "sounds good",
          }),
        ]}
        partial={null}
        keywords={[]}
      />,
    );

    expect(screen.getByText("Ada")).toBeTruthy();
    expect(screen.getByText("0:07")).toBeTruthy();
    expect(screen.getByText("kicking off")).toBeTruthy();

    expect(screen.getByText("Grace")).toBeTruthy();
    expect(screen.getByText("1:05")).toBeTruthy();
    expect(screen.getByText("sounds good")).toBeTruthy();
  });

  it("renders the partial after the last finalized utterance, dimmed", () => {
    render(
      <TranscriptPane
        utterances={[utterance({ text: "first" }), utterance({ id: "1-9", start: 9, text: "second" })]}
        partial={partial}
        keywords={[]}
      />,
    );

    const rows = Array.from(screen.getByTestId("transcript-list").children);
    const last = rows[rows.length - 1];

    expect(rows).toHaveLength(3);
    expect(last.getAttribute("data-testid")).toBe("partial-utterance");
    expect(last.textContent).toContain("and one more thing");
    // Dimmed so an interim result never reads as a confirmed one.
    expect(last.className).toMatch(/opacity-/);
  });

  it("omits the partial node when there is no partial", () => {
    render(<TranscriptPane utterances={[utterance()]} partial={null} keywords={[]} />);

    expect(screen.queryByTestId("partial-utterance")).toBeNull();
  });

  it("flags only the utterances that match a keyword", () => {
    const { container } = render(
      <TranscriptPane
        utterances={[
          utterance({ id: "1-0", start: 0, text: "nothing notable here" }),
          utterance({ id: "1-10", start: 10, text: "that is a blocker for us" }),
        ]}
        partial={null}
        keywords={["blocker"]}
      />,
    );

    const highlighted = screen.getAllByTestId("utterance-highlight");
    const plain = container.querySelector('[data-utterance-id="1-0"]');

    expect(highlighted).toHaveLength(1);
    expect(highlighted[0].getAttribute("data-utterance-id")).toBe("1-10");
    expect(plain?.getAttribute("data-testid")).toBe("utterance");
  });

  it("renders exactly one node per utterance id", () => {
    const utterances = [
      utterance({ id: "1-0", start: 0 }),
      utterance({ id: "1-10", start: 10 }),
      utterance({ id: "2-20", start: 20 }),
    ];

    const { container } = render(
      <TranscriptPane utterances={utterances} partial={null} keywords={[]} />,
    );

    const ids = Array.from(container.querySelectorAll("[data-utterance-id]")).map(
      (node) => node.getAttribute("data-utterance-id"),
    );

    expect(ids).toEqual(["1-0", "1-10", "2-20"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("falls back to a speaker label when the participant has no name", () => {
    render(
      <TranscriptPane
        utterances={[
          utterance({ participant: { id: 42, name: null, isHost: false } }),
        ]}
        partial={null}
        keywords={[]}
      />,
    );

    expect(screen.getByText("Speaker 42")).toBeTruthy();
  });

  it("shows an empty state until the first transcript arrives", () => {
    render(<TranscriptPane utterances={[]} partial={null} keywords={[]} />);

    expect(screen.getByTestId("transcript-empty")).toBeTruthy();
  });
});
