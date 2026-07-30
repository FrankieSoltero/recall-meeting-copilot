// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { MeetingState } from "../lib/meeting/types";
import { initialState } from "../lib/meeting/types";
import { ContextTabs } from "./ContextTabs";

const ADA = { id: 1, name: "Ada", isHost: true };
const GRACE = { id: 2, name: "Grace", isHost: false };

const KEYWORDS = ["blocker", "pricing"];

function meeting(overrides: Partial<MeetingState> = {}): MeetingState {
  return { ...initialState, ...overrides };
}

/** A meeting with 2 flag hits, 2 participants and 1 chat message. */
function seeded(): MeetingState {
  return meeting({
    utterances: [
      {
        id: "1-0",
        participant: ADA,
        text: "that is a blocker for launch",
        start: 0,
        end: 4,
      },
      {
        id: "2-10",
        participant: GRACE,
        text: "let us discuss pricing next week",
        start: 10,
        end: 14,
      },
      {
        id: "1-20",
        participant: ADA,
        text: "nothing notable here",
        start: 20,
        end: 22,
      },
    ],
    participants: [
      { participant: ADA, events: [{ action: "join", relativeTs: 0 }] },
      { participant: GRACE, events: [{ action: "join", relativeTs: 2 }] },
    ],
    chat: [{ participant: GRACE, message: "sharing the deck", relativeTs: 12 }],
  });
}

function renderTabs(
  state: MeetingState = seeded(),
  onKeywordsChange = vi.fn(),
) {
  render(
    <ContextTabs
      state={state}
      keywords={KEYWORDS}
      onKeywordsChange={onKeywordsChange}
    />,
  );

  return { onKeywordsChange };
}

function tabs() {
  return screen.getAllByRole("tab");
}

describe("ContextTabs", () => {
  it("renders one tab per context pane, labelled and counted", () => {
    renderTabs();

    expect(tabs().map((tab) => tab.textContent)).toEqual([
      "Flags2",
      "People2",
      "Chat1",
    ]);

    expect(screen.getByTestId("context-tab-count-flags").textContent).toBe("2");
    expect(screen.getByTestId("context-tab-count-people").textContent).toBe("2");
    expect(screen.getByTestId("context-tab-count-chat").textContent).toBe("1");
  });

  it("selects Flags first and shows the keyword panel in the body", () => {
    renderTabs();

    const [flags] = tabs();

    expect(flags.getAttribute("aria-selected")).toBe("true");

    const panel = screen.getByRole("tabpanel");

    expect(panel.getAttribute("aria-labelledby")).toBe(flags.id);
    expect(panel.querySelector('[aria-label="Keyword flags"]')).not.toBeNull();
    expect(screen.getAllByTestId("keyword-hit")).toHaveLength(2);
  });

  it("swaps the body when another tab is clicked", () => {
    renderTabs();

    fireEvent.click(screen.getByRole("tab", { name: /Chat/ }));

    const panel = screen.getByRole("tabpanel");

    expect(panel.querySelector('[aria-label="Chat"]')).not.toBeNull();
    expect(screen.getByTestId("chat-row").textContent).toContain(
      "sharing the deck",
    );
    // The flags pane is gone, not merely hidden below the fold.
    expect(screen.queryByLabelText("Keyword flags")).toBeNull();
    expect(screen.queryAllByTestId("keyword-hit")).toHaveLength(0);
  });

  it("moves selection with Left/Right arrows and Home/End", () => {
    renderTabs();

    const [flags, people, chat] = tabs();

    fireEvent.keyDown(flags, { key: "ArrowRight" });
    expect(people.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(people);
    expect(
      screen.getByRole("tabpanel").querySelector('[aria-label="Participants"]'),
    ).not.toBeNull();

    fireEvent.keyDown(people, { key: "ArrowLeft" });
    expect(flags.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(flags, { key: "End" });
    expect(chat.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(chat, { key: "Home" });
    expect(flags.getAttribute("aria-selected")).toBe("true");

    // Arrows wrap rather than dead-ending at the edges.
    fireEvent.keyDown(flags, { key: "ArrowLeft" });
    expect(chat.getAttribute("aria-selected")).toBe("true");
  });

  it("activates the focused tab with Enter and Space", () => {
    renderTabs();

    const [, people, chat] = tabs();

    fireEvent.keyDown(people, { key: "Enter" });
    expect(people.getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(chat, { key: " " });
    expect(chat.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps exactly one tab selected, with roving tabIndex", () => {
    renderTabs();

    tabs()[0].focus();

    for (const key of ["ArrowRight", "ArrowRight", "Home", "End"]) {
      fireEvent.keyDown(document.activeElement ?? tabs()[0], { key });

      const selected = tabs().filter(
        (tab) => tab.getAttribute("aria-selected") === "true",
      );

      expect(selected).toHaveLength(1);
      expect(selected[0].tabIndex).toBe(0);
      expect(
        tabs()
          .filter((tab) => tab !== selected[0])
          .map((tab) => tab.tabIndex),
      ).toEqual([-1, -1]);
    }
  });

  it("still renders a tab whose count is zero, muted", () => {
    renderTabs(meeting());

    expect(tabs()).toHaveLength(3);

    const chat = screen.getByTestId("context-tab-count-chat");

    expect(chat.textContent).toBe("0");
    expect(chat.getAttribute("data-empty")).toBe("true");
    expect(
      screen.getByTestId("context-tab-count-flags").getAttribute("data-empty"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("tab", { name: /Chat/ }));
    expect(screen.getByTestId("chat-empty")).toBeTruthy();
  });

  it("propagates keyword edits made inside the Flags tab", () => {
    const { onKeywordsChange } = renderTabs();

    fireEvent.change(screen.getByTestId("keyword-input"), {
      target: { value: "launch" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(onKeywordsChange).toHaveBeenCalledTimes(1);
    expect(onKeywordsChange).toHaveBeenCalledWith([...KEYWORDS, "launch"]);

    fireEvent.click(screen.getByTestId("keyword-remove-blocker"));
    expect(onKeywordsChange).toHaveBeenLastCalledWith(["pricing"]);
  });

  it("scrolls the body internally rather than growing the page", () => {
    renderTabs();

    const panel = screen.getByRole("tabpanel");

    expect(panel.className).toContain("overflow-y-auto");
    expect(screen.getByTestId("context-tabs").className).toMatch(/max-h-\[/);
    // The body is the ONLY scroller in the rail: the panes it composes cap
    // their own lists at `max-h-64`, which would strand rows behind a second,
    // shorter scrollbar while the tab body still had room. Released here in
    // CSS rather than by editing the panes.
    expect(panel.className).toContain("[&_ol]:max-h-none");
  });
});
