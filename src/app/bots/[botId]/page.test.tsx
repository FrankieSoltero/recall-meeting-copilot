// @vitest-environment jsdom

import { act, fireEvent, render, screen, within } from "@testing-library/react";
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

  it("scrolls the timeline only — the rail is one tabbed panel that never scrolls", async () => {
    await renderPage(
      meeting({
        statuses: [
          { code: "in_call_recording", subCode: null, updatedAt: "2026-07-30T10:00:00.000Z" },
        ],
      }),
    );

    const rail = screen.getByTestId("meeting-rail");

    expect(rail.className).not.toContain("overflow-y");

    // The page itself is bounded to the viewport on a laptop: the columns
    // inside it absorb the leftover height, so no total ever spills onto the
    // document and grows a page scrollbar. The height itself is derived from
    // the shell (`layout.tsx`'s flex column), not a hardcoded pixel offset.
    expect(rail.closest("main")?.className).toContain("lg:h-full");
    expect(rail.closest("main")?.className).toContain("lg:min-h-0");

    // One panel carrying three tabs, not a stack: the rail is bounded, so the
    // page cannot grow past the fold no matter how much context arrives.
    expect(rail.querySelector('[data-testid="context-tabs"]')).not.toBeNull();
    expect(within(rail).getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Flags0",
      "People0",
      "Chat0",
    ]);
    expect(rail.querySelector('[aria-label="Keyword flags"]')).not.toBeNull();
    // Only the selected pane is mounted.
    expect(rail.querySelector('[aria-label="Participants"]')).toBeNull();
    expect(rail.querySelector('[aria-label="Chat"]')).toBeNull();

    // Talk time and status moved up into the full-width strip above.
    expect(rail.querySelector('[aria-label="Talk time"]')).toBeNull();
    expect(rail.querySelector('[aria-label="Bot status"]')).toBeNull();

    // The stepper is the vitals panel's second row, not a panel of its own: a
    // whole full-width card spent on four dots is height this page cannot buy.
    const vitals = screen.getByTestId("meeting-vitals");
    expect(vitals.querySelector('[data-testid="status-stepper"]')).not.toBeNull();
    expect(screen.getByLabelText("Meeting timeline")).toBeTruthy();
  });

  it("keeps the same vitals, stepper and tabbed rail above the post-call panel", async () => {
    await renderPage(
      meeting({
        ended: true,
        statuses: [
          { code: "done", subCode: null, updatedAt: "2026-07-30T10:30:00.000Z" },
        ],
        participants: [
          { participant: speaker(1, "Ada"), events: [{ action: "join", relativeTs: 0 }] },
        ],
        chat: [{ participant: speaker(1, "Ada"), message: "thanks all", relativeTs: 9 }],
      }),
    );

    // Post-call reads the same strip: one vitals card carrying the stepper.
    const vitals = screen.getByTestId("meeting-vitals");
    expect(vitals.querySelector('[data-testid="status-stepper"]')).not.toBeNull();
    expect(vitals.querySelector('[aria-label="Bot status"]')).not.toBeNull();
    expect(screen.queryByLabelText("Meeting timeline")).toBeNull();

    const rail = screen.getByTestId("meeting-rail");

    // Post-call the axis is gone, so presence and chat live here — but behind
    // tabs, not stacked below the keyword panel as they used to be.
    expect(rail.querySelector('[aria-label="Keyword flags"]')).not.toBeNull();
    expect(rail.querySelector('[aria-label="Participants"]')).toBeNull();

    fireEvent.click(within(rail).getByRole("tab", { name: /People/ }));
    expect(rail.querySelector('[aria-label="Participants"]')).not.toBeNull();
    expect(screen.getByTestId("participant-row").textContent).toContain("Ada");

    fireEvent.click(within(rail).getByRole("tab", { name: /Chat/ }));
    expect(screen.getByTestId("chat-row").textContent).toContain("thanks all");
    expect(rail.querySelector('[aria-label="Keyword flags"]')).toBeNull();
  });

  it("keeps keyword edits in the tabbed rail driving the timeline highlights", async () => {
    await renderPage(
      meeting({
        statuses: [
          { code: "in_call_recording", subCode: null, updatedAt: "2026-07-30T10:00:00.000Z" },
        ],
        utterances: [
          {
            id: "1-0",
            participant: speaker(1, "Ada"),
            text: "we ship on tuesday",
            start: 0,
            end: 3,
          },
        ],
      }),
    );

    // No default keyword matches this line, so the flags badge starts at zero.
    expect(screen.getByTestId("context-tab-count-flags").textContent).toBe("0");

    fireEvent.change(screen.getByTestId("keyword-input"), {
      target: { value: "tuesday" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    // One owner for the list: the badge, the hit row and the vitals count all
    // move together off a single edit.
    expect(screen.getByTestId("context-tab-count-flags").textContent).toBe("1");
    expect(screen.getAllByTestId("keyword-hit")).toHaveLength(1);
    expect(screen.getByTestId("meeting-flag-count").textContent).toContain("1");
  });

  describe("export", () => {
    it("sits in the always-visible vitals strip", async () => {
      const vitals = await renderPage(meeting());

      expect(within(vitals).getByTestId("export-button")).toBeTruthy();
    });

    it("survives the swap to the post-call reading", async () => {
      // Ending the call replaces the primary column with `PostCallPanel`. The
      // vitals strip — and the export with it — must outlive that swap, or the
      // report becomes unreachable exactly when it is most wanted.
      const vitals = await renderPage(
        meeting({
          ended: true,
          statuses: [
            { code: "done", subCode: null, updatedAt: "2026-07-30T10:00:00.000Z" },
          ],
        }),
      );

      expect(within(vitals).getByTestId("export-button")).toBeTruthy();
    });

    it("exports with the keyword list the user just edited", async () => {
      const createObjectURL = vi.fn<(blob: Blob) => string>(() => "blob:mock");
      vi.stubGlobal("URL", {
        ...URL,
        createObjectURL,
        revokeObjectURL: vi.fn(),
      });
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
        () => {},
      );

      try {
        await renderPage(
          meeting({
            utterances: [
              {
                id: "1-0",
                participant: speaker(1, "Ada"),
                text: "we ship on tuesday",
                start: 0,
                end: 3,
              },
            ],
          }),
        );

        fireEvent.change(screen.getByTestId("keyword-input"), {
          target: { value: "tuesday" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Add" }));

        fireEvent.click(screen.getByTestId("export-button"));
        fireEvent.click(screen.getByTestId("export-json"));

        const report = JSON.parse(
          await createObjectURL.mock.calls[0][0].text(),
        );

        // The page owns the keyword list and hands the SAME array to the flags
        // panel, the timeline and the export — so a term added a second ago is
        // already categorising the downloaded report.
        expect(report.keywords).toContain("tuesday");
        expect(report.keywordGroups[0].keyword).toBe("tuesday");
        expect(report.transcript[0].keywords).toEqual(["tuesday"]);
      } finally {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
      }
    });
  });
});
