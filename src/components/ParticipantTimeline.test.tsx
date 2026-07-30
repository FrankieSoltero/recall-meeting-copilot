// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ParticipantTimeline } from "./ParticipantTimeline";

describe("ParticipantTimeline", () => {
  it("renders a row per participant with joined/left markers at m:ss", () => {
    render(
      <ParticipantTimeline
        participants={[
          {
            participant: { id: 1, name: "Ada", isHost: true },
            events: [
              { action: "join", relativeTs: 0 },
              { action: "leave", relativeTs: 65 },
            ],
          },
          {
            participant: { id: 2, name: "Grace", isHost: false },
            events: [{ action: "join", relativeTs: 7 }],
          },
        ]}
      />,
    );

    const rows = screen.getAllByTestId("participant-row");
    const ada = rows.find((row) => row.getAttribute("data-participant-id") === "1");
    const grace = rows.find((row) => row.getAttribute("data-participant-id") === "2");

    expect(rows).toHaveLength(2);

    expect(ada?.textContent).toContain("Ada");
    expect(ada?.textContent).toContain("Joined 0:00");
    expect(ada?.textContent).toContain("Left 1:05");

    expect(grace?.textContent).toContain("Grace");
    expect(grace?.textContent).toContain("Joined 0:07");
    expect(grace?.textContent).not.toContain("Left");
  });

  it("renders every marker in event order, including rejoins", () => {
    render(
      <ParticipantTimeline
        participants={[
          {
            participant: { id: 1, name: "Ada", isHost: true },
            events: [
              { action: "join", relativeTs: 0 },
              { action: "leave", relativeTs: 30 },
              { action: "join", relativeTs: 90 },
            ],
          },
        ]}
      />,
    );

    const markers = screen
      .getAllByTestId("participant-marker")
      .map((node) => node.textContent);

    expect(markers).toEqual(["Joined 0:00", "Left 0:30", "Joined 1:30"]);
  });

  it("falls back to a speaker label when the participant has no name", () => {
    render(
      <ParticipantTimeline
        participants={[
          {
            participant: { id: 42, name: null, isHost: false },
            events: [{ action: "join", relativeTs: 3 }],
          },
        ]}
      />,
    );

    expect(screen.getByText("Speaker 42")).toBeTruthy();
  });

  it("shows an empty state when nobody has joined yet", () => {
    render(<ParticipantTimeline participants={[]} />);

    expect(screen.getByTestId("participants-empty")).toBeTruthy();
    expect(screen.queryAllByTestId("participant-row")).toHaveLength(0);
  });
});
