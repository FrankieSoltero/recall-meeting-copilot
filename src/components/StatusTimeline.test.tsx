// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { StatusEntry } from "../lib/meeting/types";
import { StatusTimeline } from "./StatusTimeline";

function status(
  code: string,
  updatedAt: string,
  subCode: string | null = null,
): StatusEntry {
  return { code, subCode, updatedAt };
}

/** The demo fixture's happy-path sequence, plus one sub-coded entry. */
const HAPPY_PATH: StatusEntry[] = [
  status("joining_call", "2026-07-30T10:00:00.000Z"),
  status("in_call_recording", "2026-07-30T10:01:30.000Z"),
  status("call_ended", "2026-07-30T10:31:00.000Z", "bot_removed"),
  status("done", "2026-07-30T10:33:00.000Z"),
];

describe("StatusTimeline", () => {
  it("renders one step per status with code, sub-code and timestamp", () => {
    render(<StatusTimeline statuses={HAPPY_PATH} />);

    const entries = screen.getAllByTestId("status-entry");
    // `done` is terminal, so nothing is projected past it.
    expect(entries).toHaveLength(4);

    // Raw codes, in arrival order.
    expect(entries.map((entry) => entry.getAttribute("data-code"))).toEqual([
      "joining_call",
      "in_call_recording",
      "call_ended",
      "done",
    ]);

    // Sub-code is shown only where one is present.
    expect(entries[2].textContent).toContain("bot_removed");
    expect(entries[0].textContent).not.toContain("bot_removed");

    // Every entry carries its own machine-readable timestamp.
    for (const [index, entry] of entries.entries()) {
      const time = entry.querySelector("time");
      expect(time).not.toBeNull();
      expect(time?.getAttribute("dateTime")).toBe(HAPPY_PATH[index].updatedAt);
      expect(time?.textContent ?? "").toMatch(/\d{1,2}:\d{2}/);
    }
  });

  // The hint is the actionable half of a status ("let it in"), and it is
  // actionable only for the step the bot is actually on. Printing all of them
  // is what made the old vertical list too tall to keep on screen.
  it("prints the hint of the current step only, keeping the rest as titles", () => {
    render(<StatusTimeline statuses={HAPPY_PATH} />);

    const entries = screen.getAllByTestId("status-entry");

    expect(entries[3].getAttribute("data-state")).toBe("current");
    expect(entries[3].textContent).toContain("Media ready");

    // Past steps keep the exact same wording, addressable on hover.
    expect(entries[0].getAttribute("data-state")).toBe("past");
    expect(entries[0].textContent).not.toContain(
      "Bot is connecting to the meeting",
    );
    expect(entries[0].getAttribute("title")).toBe(
      "Bot is connecting to the meeting",
    );
    expect(entries[2].getAttribute("title")).toBe("Call over — processing media");
  });

  it("shows the detour a meeting actually took rather than a canonical path", () => {
    render(
      <StatusTimeline
        statuses={[
          status("joining_call", "2026-07-30T10:00:00.000Z"),
          status("in_waiting_room", "2026-07-30T10:00:10.000Z"),
          status("in_call_recording", "2026-07-30T10:00:40.000Z"),
        ]}
      />,
    );

    const entries = screen.getAllByTestId("status-entry");
    const codes = entries.map((entry) => entry.getAttribute("data-code"));

    // What happened, in order — the waiting-room detour included.
    expect(codes.slice(0, 3)).toEqual([
      "joining_call",
      "in_waiting_room",
      "in_call_recording",
    ]);
    expect(entries.map((entry) => entry.getAttribute("data-state")).slice(0, 3)).toEqual(
      ["past", "past", "current"],
    );

    // What is still ahead, drawn as outlines with no timestamp of their own.
    expect(codes.slice(3)).toEqual(["call_ended", "done"]);
    for (const entry of entries.slice(3)) {
      expect(entry.getAttribute("data-state")).toBe("future");
      expect(entry.querySelector("time")).toBeNull();
    }
  });

  it("marks a fatal current step with the alarm token and projects nothing after it", () => {
    render(
      <StatusTimeline
        statuses={[
          status("joining_call", "2026-07-30T10:00:00.000Z"),
          status("fatal", "2026-07-30T10:00:20.000Z", "meeting_not_found"),
        ]}
      />,
    );

    const entries = screen.getAllByTestId("status-entry");

    expect(entries).toHaveLength(2);
    expect(entries[1].getAttribute("data-state")).toBe("current");
    expect(entries[1].getAttribute("data-tone")).toBe("flag");
    expect(entries[1].innerHTML).toContain("--color-flag");
  });

  it("marks a denied-recording current step with the alarm token too", () => {
    render(
      <StatusTimeline
        statuses={[
          status("in_call_not_recording", "2026-07-30T10:00:00.000Z"),
          status("recording_permission_denied", "2026-07-30T10:00:30.000Z"),
        ]}
      />,
    );

    const entries = screen.getAllByTestId("status-entry");
    const current = entries.find(
      (entry) => entry.getAttribute("data-state") === "current",
    );

    expect(current?.getAttribute("data-code")).toBe(
      "recording_permission_denied",
    );
    expect(current?.getAttribute("data-tone")).toBe("flag");
  });

  it("scrolls the stepper itself sideways rather than the page", () => {
    render(<StatusTimeline statuses={HAPPY_PATH} />);

    const stepper = screen.getByTestId("status-stepper");

    expect(stepper.className).toContain("overflow-x-auto");
    expect(stepper.className).not.toContain("overflow-y");
  });

  // The stepper shares the vitals panel's full width, so a fixed-width rule
  // packed every step against the left edge and left half the row empty. The
  // rules take the slack instead — and keep a floor, so an overflowing history
  // scrolls the strip rather than collapsing the connectors to nothing.
  it("spreads the steps across the row with elastic connector rules", () => {
    render(<StatusTimeline statuses={HAPPY_PATH} />);

    const connectors = screen.getAllByTestId("status-connector");

    // One rule between steps — the first step opens the row without one.
    expect(connectors).toHaveLength(screen.getAllByTestId("status-entry").length - 1);

    for (const rule of connectors) {
      expect(rule.className).toContain("flex-1");
      expect(rule.className).toContain("min-w-4");
      expect(rule.className).not.toMatch(/\bw-5\b/);
    }

    // The steps themselves never shrink: they hold their intrinsic width and
    // the strip's own `overflow-x-auto` takes over once they stop fitting.
    for (const entry of screen.getAllByTestId("status-entry")) {
      expect(entry.className).toContain("shrink-0");
    }
    // Only the steps that carry a rule grow, so the row stays left-anchored.
    expect(screen.getAllByTestId("status-entry").slice(1).every((entry) =>
      entry.className.includes("grow"),
    )).toBe(true);
  });

  // Folded into the vitals panel: one card, two rows, separated by a hairline.
  // Its own card chrome would draw a box inside a box.
  it("renders as a hairline-separated row rather than its own card", () => {
    render(<StatusTimeline statuses={HAPPY_PATH} />);

    const section = screen.getByLabelText("Bot status");

    expect(section.className).toContain("border-t");
    expect(section.className).toContain("border-edge");
    expect(section.className).not.toContain("bg-panel");
    expect(section.className).not.toContain("rounded");
  });

  // Severity is asserted through `data-severity` plus the design token the
  // banner paints with — never a raw Tailwind colour name. The palette moved
  // from `red`/`amber` to the semantic `--color-flag` token in the Signal
  // restyle, and a test pinned to a hue fails on a rebrand that changed nothing
  // it actually cares about.
  it("shows a flagged fatal banner with code, sub-code and hint", () => {
    render(
      <StatusTimeline
        statuses={[
          status("joining_call", "2026-07-30T10:00:00.000Z"),
          status("fatal", "2026-07-30T10:00:20.000Z", "meeting_not_found"),
        ]}
      />,
    );

    const banner = screen.getByTestId("status-banner-fatal");

    expect(banner.getAttribute("data-severity")).toBe("error");
    expect(banner.className).toContain("flag");
    expect(banner.textContent).toContain("fatal");
    expect(banner.textContent).toContain("meeting_not_found");
    expect(banner.textContent).toContain("Bot failed — see sub-code");
  });

  it("shows a warning waiting-room banner only while the bot is still waiting", () => {
    const { rerender } = render(
      <StatusTimeline
        statuses={[
          status("joining_call", "2026-07-30T10:00:00.000Z"),
          status("in_waiting_room", "2026-07-30T10:00:10.000Z"),
        ]}
      />,
    );

    const banner = screen.getByTestId("status-banner-in_waiting_room");

    expect(banner.getAttribute("data-severity")).toBe("warning");
    // A warning wears the flag colour only on its edge; the error banner above
    // is the one that goes flag-coloured throughout.
    expect(banner.className).not.toContain("text-flag");
    expect(banner.getAttribute("style") ?? "").toContain("--color-flag");
    expect(banner.textContent).toContain(
      "Bot is waiting to be admitted — let it in",
    );

    // Once the bot is admitted the call to action is stale and must go away.
    rerender(
      <StatusTimeline
        statuses={[
          status("joining_call", "2026-07-30T10:00:00.000Z"),
          status("in_waiting_room", "2026-07-30T10:00:10.000Z"),
          status("in_call_recording", "2026-07-30T10:00:40.000Z"),
        ]}
      />,
    );

    expect(screen.queryByTestId("status-banner-in_waiting_room")).toBeNull();
  });

  it("shows a flagged permission-denied banner that survives later statuses", () => {
    render(
      <StatusTimeline
        statuses={[
          status("in_call_not_recording", "2026-07-30T10:00:00.000Z"),
          status("recording_permission_denied", "2026-07-30T10:00:30.000Z"),
          status("call_ended", "2026-07-30T10:20:00.000Z"),
        ]}
      />,
    );

    const banner = screen.getByTestId("status-banner-recording_permission_denied");

    expect(banner.getAttribute("data-severity")).toBe("error");
    expect(banner.className).toContain("flag");
    expect(banner.textContent).toContain("Host denied recording permission");
  });
});
