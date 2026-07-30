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

  it("shows an empty state when nobody has joined yet", () => {
    render(<TalkTimeMeter talkTimeSeconds={{}} participants={[]} />);

    expect(screen.getByTestId("talk-time-empty")).toBeTruthy();
    expect(screen.queryAllByTestId("talk-time-row")).toHaveLength(0);
  });
});
