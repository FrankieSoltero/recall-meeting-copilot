// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Panel } from "./Panel";
import { SpeakerDot } from "./SpeakerDot";

describe("Panel", () => {
  it("names the section landmark and renders the heading and children", () => {
    render(
      <Panel label="Chat" title="Chat">
        <p>body</p>
      </Panel>,
    );

    const section = screen.getByRole("region", { name: "Chat" });
    expect(section.tagName).toBe("SECTION");
    expect(
      screen.getByRole("heading", { level: 2, name: "Chat" }),
    ).toBeTruthy();
    expect(section.textContent).toContain("body");
  });

  it("keeps the heading a DIRECT child of the section", () => {
    // `ContextTabs` neutralises pane chrome with `[&>section>h2]` and
    // `[&>section]`. Any wrapper element introduced here would silently break
    // that override and the rail would render a card inside a card.
    render(
      <Panel label="Participants" title="Participants">
        <ul />
      </Panel>,
    );

    const section = screen.getByRole("region", { name: "Participants" });
    expect(section.firstElementChild?.tagName).toBe("H2");
  });

  it("emits extra classes before the base chrome", () => {
    // Order is load-bearing only as a guarantee that the rendered string still
    // matches the hand-written markup this primitive replaced.
    render(
      <Panel
        label="Meeting timeline"
        title="Timeline"
        className="flex h-full min-h-0 flex-col"
      >
        <ol />
      </Panel>,
    );

    expect(screen.getByRole("region", { name: "Meeting timeline" }).className).toBe(
      "flex h-full min-h-0 flex-col rounded-[7px] border border-edge bg-panel",
    );
  });

  it("omits the leading space when no extra classes are given", () => {
    render(
      <Panel label="Chat" title="Chat">
        <ol />
      </Panel>,
    );

    expect(screen.getByRole("region", { name: "Chat" }).className).toBe(
      "rounded-[7px] border border-edge bg-panel",
    );
  });
});

describe("SpeakerDot", () => {
  it("tints itself from the shared speaker palette", () => {
    const { container } = render(<SpeakerDot participantId={2} />);
    const dot = container.firstElementChild as HTMLElement;

    expect(dot.style.backgroundColor).toBe("var(--color-speaker-2)");
  });

  it("is hidden from assistive tech", () => {
    // The dot restates the speaker name sitting next to it in every call site.
    const { container } = render(<SpeakerDot participantId={1} />);

    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("gives every pane the same dot geometry", () => {
    const { container } = render(<SpeakerDot participantId={7} />);

    expect((container.firstElementChild as HTMLElement).className).toBe(
      "h-1.5 w-1.5 shrink-0 self-center rounded-full",
    );
  });
});
