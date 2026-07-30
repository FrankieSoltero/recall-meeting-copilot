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
  it("renders one entry per status with code, sub-code, hint and timestamp", () => {
    render(<StatusTimeline statuses={HAPPY_PATH} />);

    const entries = screen.getAllByTestId("status-entry");
    expect(entries).toHaveLength(4);

    // Code + exact hint, in arrival order.
    expect(entries[0].textContent).toContain("joining_call");
    expect(entries[0].textContent).toContain("Bot is connecting to the meeting");
    expect(entries[1].textContent).toContain("in_call_recording");
    expect(entries[1].textContent).toContain("Recording in progress");
    expect(entries[2].textContent).toContain("call_ended");
    expect(entries[2].textContent).toContain("Call over — processing media");
    expect(entries[3].textContent).toContain("done");
    expect(entries[3].textContent).toContain("Media ready");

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
