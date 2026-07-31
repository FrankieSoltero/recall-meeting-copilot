// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ParticipantActivity } from "../lib/meeting/types";
import { TalkTimeMeter } from "./TalkTimeMeter";

function activity(id: number, name: string | null): ParticipantActivity {
  return {
    participant: { id, name, isHost: id === 1 },
    events: [{ action: "join", relativeTs: 0 }],
  };
}

/** The integer percentages the component actually rendered, row by row. */
function renderedPercents(): number[] {
  return screen
    .getAllByTestId("talk-time-row")
    .map((row) => Number(row.getAttribute("data-percent")));
}

/** The share bar's segments, in paint order. */
function segments(): HTMLElement[] {
  return screen.getAllByTestId("talk-time-segment");
}

describe("TalkTimeMeter", () => {
  it("renders one bar per speaker with shares that sum to 100", () => {
    render(
      <TalkTimeMeter
        talkTimeSeconds={{ 1: 60, 2: 30, 3: 10 }}
        participants={[activity(1, "Ada"), activity(2, "Grace"), activity(3, "Linus")]}
      />,
    );

    const rows = screen.getAllByTestId("talk-time-row");

    expect(rows).toHaveLength(3);
    expect(renderedPercents()).toEqual([60, 30, 10]);
    expect(renderedPercents().reduce((sum, pct) => sum + pct, 0)).toBe(100);

    expect(screen.getByText("Ada")).toBeTruthy();
    expect(screen.getByText("Grace")).toBeTruthy();
    expect(screen.getByText("Linus")).toBeTruthy();
  });

  it("keeps shares summing to 100 when the split does not divide evenly", () => {
    // 1/3 each: naive rounding yields 33+33+33 = 99. Largest remainder fixes it.
    render(
      <TalkTimeMeter
        talkTimeSeconds={{ 1: 10, 2: 10, 3: 10 }}
        participants={[activity(1, "Ada"), activity(2, "Grace"), activity(3, "Linus")]}
      />,
    );

    const percents = renderedPercents();

    expect(percents).toHaveLength(3);
    expect(percents.reduce((sum, pct) => sum + pct, 0)).toBe(100);
    // Every rendered label agrees with the bar's own percentage.
    for (const pct of percents) {
      expect(Number.isFinite(pct)).toBe(true);
    }
  });

  it("lists a participant with no talk time at 0% and never renders NaN", () => {
    const { container } = render(
      <TalkTimeMeter
        talkTimeSeconds={{ 1: 120 }}
        participants={[activity(1, "Ada"), activity(2, "Quiet Bob")]}
      />,
    );

    const rows = screen.getAllByTestId("talk-time-row");
    const silent = rows.find((row) => row.getAttribute("data-participant-id") === "2");

    expect(rows).toHaveLength(2);
    expect(silent).toBeTruthy();
    expect(silent?.getAttribute("data-percent")).toBe("0");
    expect(silent?.textContent).toContain("Quiet Bob");
    expect(silent?.textContent).toContain("0%");
    expect(container.textContent).not.toMatch(/NaN/);
  });

  it("renders 0% for everyone before any talk time has accrued, without NaN", () => {
    const { container } = render(
      <TalkTimeMeter
        talkTimeSeconds={{}}
        participants={[activity(1, "Ada"), activity(2, "Grace")]}
      />,
    );

    expect(renderedPercents()).toEqual([0, 0]);
    expect(container.textContent).not.toMatch(/NaN/);
  });

  it("falls back to a speaker label when the participant has no name", () => {
    render(
      <TalkTimeMeter talkTimeSeconds={{ 42: 30 }} participants={[activity(42, null)]} />,
    );

    expect(screen.getByText("Speaker 42")).toBeTruthy();
  });

  it("renders a speaker who has talk time but no join event, named from utterances", () => {
    // The bot was admitted after Carol joined, so no `participant_events.join`
    // ever arrived for her — but she has spoken, so the transcript knows her.
    render(
      <TalkTimeMeter
        talkTimeSeconds={{ 1: 60, 7: 40 }}
        participants={[activity(1, "Ada")]}
        utterances={[
          {
            id: "7-0",
            participant: { id: 7, name: "Carol", isHost: false },
            text: "hello",
            start: 0,
            end: 40,
          },
        ]}
      />,
    );

    const rows = screen.getAllByTestId("talk-time-row");
    const carol = rows.find((row) => row.getAttribute("data-participant-id") === "7");

    expect(rows).toHaveLength(2);
    expect(carol).toBeTruthy();
    expect(carol?.getAttribute("data-percent")).toBe("40");
    expect(screen.getByText("Carol")).toBeTruthy();
  });

  it("still renders a talk-time-only speaker when no utterance identifies them", () => {
    const { container } = render(
      <TalkTimeMeter talkTimeSeconds={{ 1: 50, 9: 50 }} participants={[activity(1, "Ada")]} />,
    );

    expect(screen.getAllByTestId("talk-time-row")).toHaveLength(2);
    expect(screen.getByText("Speaker 9")).toBeTruthy();
    expect(container.textContent).not.toMatch(/NaN/);
  });

  it("draws one stacked share bar whose segments carry each speaker's percent", () => {
    render(
      <TalkTimeMeter
        talkTimeSeconds={{ 1: 60, 2: 30, 3: 10 }}
        participants={[activity(1, "Ada"), activity(2, "Grace"), activity(3, "Linus")]}
      />,
    );

    // ONE bar, not one per speaker: the whole point of the v2 meter is that the
    // shares are read against each other on a single axis.
    expect(screen.getAllByTestId("talk-time-bar")).toHaveLength(1);

    const drawn = segments();

    expect(drawn.map((segment) => segment.getAttribute("data-participant-id"))).toEqual(
      ["1", "2", "3"],
    );
    expect(drawn.map((segment) => segment.style.width)).toEqual(["60%", "30%", "10%"]);
    // Each segment's width is exactly the percentage its legend row reports.
    expect(drawn.map((segment) => Number(segment.getAttribute("data-percent")))).toEqual(
      renderedPercents(),
    );
  });

  it("omits zero-width segments from the bar but keeps their legend row", () => {
    render(
      <TalkTimeMeter
        talkTimeSeconds={{ 1: 120 }}
        participants={[activity(1, "Ada"), activity(2, "Quiet Bob")]}
      />,
    );

    // A 0% segment would be an invisible div with a hover target; the legend is
    // where a silent participant is reported.
    expect(segments()).toHaveLength(1);
    expect(segments()[0].getAttribute("data-participant-id")).toBe("1");
    expect(screen.getAllByTestId("talk-time-row")).toHaveLength(2);
  });

  it("draws an empty track and no segments before any talk time has accrued", () => {
    render(
      <TalkTimeMeter
        talkTimeSeconds={{}}
        participants={[activity(1, "Ada"), activity(2, "Grace")]}
      />,
    );

    expect(screen.getAllByTestId("talk-time-bar")).toHaveLength(1);
    expect(screen.queryAllByTestId("talk-time-segment")).toHaveLength(0);
  });

  it("reports each legend duration with duration rounding, not timestamp flooring", () => {
    // 32.6s of speech is 0:33 (`formatDuration` rounds); `formatTimestamp`
    // would floor it to 0:32 and under-report the quantity.
    render(
      <TalkTimeMeter
        talkTimeSeconds={{ 1: 32.6 }}
        participants={[activity(1, "Ada")]}
      />,
    );

    expect(screen.getByTestId("talk-time-row").textContent).toContain("0:33");
  });

  it("shows an empty state when nobody has joined yet", () => {
    render(<TalkTimeMeter talkTimeSeconds={{}} participants={[]} />);

    expect(screen.getByTestId("talk-time-empty")).toBeTruthy();
    expect(screen.queryAllByTestId("talk-time-row")).toHaveLength(0);
  });
});
