// @vitest-environment jsdom

import { act, render, screen } from "@testing-library/react";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/meeting/use-meeting", () => ({ useMeeting: vi.fn() }));

import type { MeetingState } from "../../../lib/meeting/types";
import { initialState } from "../../../lib/meeting/types";
import { useMeeting } from "../../../lib/meeting/use-meeting";
import Page from "./page";

const useMeetingMock = vi.mocked(useMeeting);

function speaker(id: number, name: string) {
  return { id, name, isHost: id === 1 };
}

function meeting(overrides: Partial<MeetingState> = {}): MeetingState {
  return { ...initialState, ...overrides };
}

/**
 * Renders the page, resolving the Next 15+ promise-shaped `params`.
 *
 * The page unwraps `params` with `use()`, so its first render suspends; the
 * `await act` is what lets React resume it before anything is asserted.
 */
async function renderPage(state: MeetingState, connected = true) {
  useMeetingMock.mockReturnValue({ state, connected });

  await act(async () => {
    render(
      <Suspense fallback={null}>
        <Page params={Promise.resolve({ botId: "bot-42" })} />
      </Suspense>,
    );
  });

  return screen.getByTestId("meeting-vitals");
}

describe("bot page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the bot id, phase and talk-time share in one always-visible strip", async () => {
    const vitals = await renderPage(
      meeting({
        statuses: [
          { code: "in_call_recording", subCode: null, updatedAt: "2026-07-30T10:00:00.000Z" },
        ],
        participants: [
          { participant: speaker(1, "Ada"), events: [{ action: "join", relativeTs: 0 }] },
          { participant: speaker(2, "Grace"), events: [{ action: "join", relativeTs: 0 }] },
        ],
        talkTimeSeconds: { 1: 90, 2: 30 },
      }),
    );

    expect(vitals.textContent).toContain("bot-42");
    // The phase pill and the talk-time bar are peers inside the strip, so the
    // headline number is legible without scrolling anything.
    expect(vitals.querySelector('[data-testid="meeting-phase"]')).not.toBeNull();
    expect(vitals.querySelector('[data-testid="talk-time-bar"]')).not.toBeNull();
    expect(vitals.textContent).toContain("75%");
    expect(vitals.textContent).toContain("25%");
  });

  it("derives elapsed time from the newest moment already in the state", async () => {
    // No ticking clock: the axis's own last moment is the elapsed time, and the
    // state already carries it. 95.4s of transcript reads 1:35.
    const vitals = await renderPage(
      meeting({
        utterances: [
          {
            id: "1-0",
            participant: speaker(1, "Ada"),
            text: "we have a blocker on pricing",
            start: 0,
            end: 95.4,
          },
        ],
        participants: [
          {
            participant: speaker(1, "Ada"),
            events: [
              { action: "join", relativeTs: 0 },
              { action: "leave", relativeTs: 200 },
            ],
          },
        ],
        chat: [
          { participant: speaker(1, "Ada"), message: "hi", relativeTs: 12 },
        ],
      }),
    );

    // The latest moment across every stream wins — here the 200s leave.
    expect(screen.getByTestId("meeting-elapsed").textContent).toContain("3:20");
    expect(vitals.textContent).toContain("3:20");
  });

  it("counts utterances and keyword flags in the vitals strip", async () => {
    await renderPage(
      meeting({
        utterances: [
          {
            id: "1-0",
            participant: speaker(1, "Ada"),
            text: "the blocker is pricing",
            start: 0,
            end: 4,
          },
          {
            id: "2-5",
            participant: speaker(2, "Grace"),
            text: "nothing notable",
            start: 5,
            end: 8,
          },
        ],
      }),
    );

    expect(screen.getByTestId("meeting-utterance-count").textContent).toContain("2");
    // "blocker" and "pricing" are two default keywords in one utterance.
    expect(screen.getByTestId("meeting-flag-count").textContent).toContain("2");
  });

  it("reads zero elapsed and zero counts before anything has happened", async () => {
    await renderPage(meeting());

    expect(screen.getByTestId("meeting-elapsed").textContent).toContain("0:00");
    expect(screen.getByTestId("meeting-utterance-count").textContent).toContain("0");
    expect(screen.getByTestId("meeting-flag-count").textContent).toContain("0");
  });

  it("scrolls the timeline only — the rail holds keyword flags and never scrolls", async () => {
    await renderPage(
      meeting({
        statuses: [
          { code: "in_call_recording", subCode: null, updatedAt: "2026-07-30T10:00:00.000Z" },
        ],
      }),
    );

    const rail = screen.getByTestId("meeting-rail");

    expect(rail.className).not.toContain("overflow-y");
    expect(rail.querySelector('[aria-label="Keyword flags"]')).not.toBeNull();
    // Talk time and status moved up into the full-width strip above.
    expect(rail.querySelector('[aria-label="Talk time"]')).toBeNull();
    expect(rail.querySelector('[aria-label="Bot status"]')).toBeNull();

    // The stepper is full width, above the two-column split.
    expect(screen.getByTestId("status-stepper")).toBeTruthy();
    expect(screen.getByLabelText("Meeting timeline")).toBeTruthy();
  });

  it("keeps the same vitals and stepper above the post-call panel", async () => {
    await renderPage(
      meeting({
        ended: true,
        statuses: [
          { code: "done", subCode: null, updatedAt: "2026-07-30T10:30:00.000Z" },
        ],
      }),
    );

    expect(screen.getByTestId("meeting-vitals")).toBeTruthy();
    expect(screen.getByTestId("status-stepper")).toBeTruthy();
    expect(screen.getByTestId("meeting-rail").querySelector('[aria-label="Keyword flags"]')).not.toBeNull();
    expect(screen.queryByLabelText("Meeting timeline")).toBeNull();
  });
});
