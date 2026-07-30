// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/meeting/store", () => ({ listBots: vi.fn() }));

import { listBots } from "../lib/meeting/store";
import Home from "./page";

const listBotsMock = vi.mocked(listBots);

describe("Home", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listBotsMock.mockReturnValue([]);
  });

  it("offers the join form, the replay button and an explainer when no bots exist", () => {
    render(<Home />);

    expect(screen.getByLabelText(/meeting url/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /start copilot/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /replay demo/i })).toBeTruthy();
    expect(screen.getByTestId("home-explainer").textContent).toBeTruthy();
    expect(screen.queryByTestId("bot-row")).toBeNull();
    expect(screen.getByTestId("bot-list-empty")).toBeTruthy();
  });

  it("lists each bot with its id, a live/ended badge and a link to its page", () => {
    listBotsMock.mockReturnValue([
      { botId: "bot-live", ended: false, eventCount: 3 },
      { botId: "replay-1", ended: true, eventCount: 12 },
    ]);

    render(<Home />);

    const rows = screen.getAllByTestId("bot-row");
    expect(rows).toHaveLength(2);

    const live = within(rows[0]);
    expect(live.getByText("bot-live")).toBeTruthy();
    expect(live.getByTestId("bot-status-badge").textContent).toMatch(/live/i);
    expect(live.getByRole("link").getAttribute("href")).toBe("/bots/bot-live");

    const ended = within(rows[1]);
    expect(ended.getByText("replay-1")).toBeTruthy();
    expect(ended.getByTestId("bot-status-badge").textContent).toMatch(/ended/i);
    expect(ended.getByRole("link").getAttribute("href")).toBe("/bots/replay-1");
  });
});
