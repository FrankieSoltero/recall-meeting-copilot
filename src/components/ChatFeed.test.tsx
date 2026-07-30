// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatFeed } from "./ChatFeed";

describe("ChatFeed", () => {
  it("renders a row per message with speaker, m:ss and text", () => {
    render(
      <ChatFeed
        chat={[
          {
            participant: { id: 1, name: "Ada", isHost: true },
            message: "here is the deck",
            relativeTs: 5,
          },
          {
            participant: { id: 2, name: "Grace", isHost: false },
            message: "thanks, looking now",
            relativeTs: 72,
          },
        ]}
      />,
    );

    const rows = screen.getAllByTestId("chat-row");

    expect(rows).toHaveLength(2);

    expect(rows[0].textContent).toContain("Ada");
    expect(rows[0].textContent).toContain("0:05");
    expect(rows[0].textContent).toContain("here is the deck");

    expect(rows[1].textContent).toContain("Grace");
    expect(rows[1].textContent).toContain("1:12");
    expect(rows[1].textContent).toContain("thanks, looking now");
  });

  it("keeps messages in arrival order", () => {
    render(
      <ChatFeed
        chat={[
          {
            participant: { id: 1, name: "Ada", isHost: true },
            message: "first",
            relativeTs: 1,
          },
          {
            participant: { id: 1, name: "Ada", isHost: true },
            message: "second",
            relativeTs: 2,
          },
        ]}
      />,
    );

    const texts = screen
      .getAllByTestId("chat-row")
      .map((row) => row.textContent ?? "");

    expect(texts[0]).toContain("first");
    expect(texts[1]).toContain("second");
  });

  it("falls back to a speaker label when the participant has no name", () => {
    render(
      <ChatFeed
        chat={[
          {
            participant: { id: 42, name: null, isHost: false },
            message: "anonymous hello",
            relativeTs: 0,
          },
        ]}
      />,
    );

    expect(screen.getByText("Speaker 42")).toBeTruthy();
  });

  it("shows an empty state when no chat has arrived", () => {
    render(<ChatFeed chat={[]} />);

    expect(screen.getByTestId("chat-empty")).toBeTruthy();
    expect(screen.queryAllByTestId("chat-row")).toHaveLength(0);
  });
});
