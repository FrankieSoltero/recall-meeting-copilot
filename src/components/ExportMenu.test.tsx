// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExportMenu } from "./ExportMenu";
import { initialState } from "../lib/meeting/types";
import type { MeetingState } from "../lib/meeting/types";

const ADA = { id: 1, name: "Ada", isHost: true };

function stateWith(partial: Partial<MeetingState>): MeetingState {
  return { ...initialState, ...partial };
}

function sampleState(): MeetingState {
  return stateWith({
    botId: "bot_abc",
    statuses: [
      { code: "joining_call", subCode: null, updatedAt: "2026-07-31T18:04:00Z" },
    ],
    utterances: [
      {
        id: "1-0",
        participant: ADA,
        text: "the pricing is a blocker",
        start: 0,
        end: 5,
      },
    ],
    talkTimeSeconds: { 1: 5 },
  });
}

/** The blob URL handed back by the stubbed `createObjectURL`. */
const BLOB_URL = "blob:mock-url";

let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;
let clicks: { href: string; download: string }[];

beforeEach(() => {
  clicks = [];

  // jsdom implements neither of these; without stubs the component throws.
  createObjectURL = vi.fn(() => BLOB_URL);
  revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL,
    revokeObjectURL,
  });

  // A real `click()` on a download anchor makes jsdom attempt a navigation it
  // cannot perform; recording the attempt is the assertable part anyway.
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    function (this: HTMLAnchorElement) {
      clicks.push({ href: this.href, download: this.download });
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Reads back the text the component put into the Blob it downloaded. */
async function downloadedText(): Promise<string> {
  const blob = createObjectURL.mock.calls[0][0] as Blob;

  return blob.text();
}

function openMenu() {
  fireEvent.click(screen.getByTestId("export-button"));
}

describe("ExportMenu", () => {
  it("starts closed, showing only the trigger", () => {
    render(<ExportMenu state={sampleState()} keywords={["pricing"]} />);

    expect(screen.getByTestId("export-button").getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(screen.queryByTestId("export-menu")).toBeNull();
  });

  it("opens to both formats", () => {
    render(<ExportMenu state={sampleState()} keywords={["pricing"]} />);
    openMenu();

    expect(screen.getByTestId("export-button").getAttribute("aria-expanded")).toBe(
      "true",
    );
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    expect(screen.getByTestId("export-markdown")).toBeTruthy();
    expect(screen.getByTestId("export-json")).toBeTruthy();
  });

  it("stays enabled for an empty meeting", () => {
    render(<ExportMenu state={initialState} keywords={[]} />);

    expect(
      (screen.getByTestId("export-button") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("downloads Markdown under a dated, bot-scoped filename", async () => {
    render(<ExportMenu state={sampleState()} keywords={["pricing"]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toBe("meeting-bot_abc-2026-07-31.md");
    expect(clicks[0].href).toContain(BLOB_URL);

    const text = await downloadedText();

    expect(text.startsWith("# Meeting report")).toBe(true);
    expect(text).toContain("the pricing is a blocker");
  });

  it("downloads JSON that parses back to the report", async () => {
    render(<ExportMenu state={sampleState()} keywords={["pricing"]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-json"));

    expect(clicks[0].download).toBe("meeting-bot_abc-2026-07-31.json");

    const report = JSON.parse(await downloadedText());

    expect(report.botId).toBe("bot_abc");
    expect(report.keywords).toEqual(["pricing"]);
    expect(report.transcript).toHaveLength(1);
  });

  it("tags each blob with its own media type", async () => {
    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect((createObjectURL.mock.calls[0][0] as Blob).type).toContain(
      "text/markdown",
    );
  });

  it("categorises the export with the keywords currently on screen", async () => {
    render(<ExportMenu state={sampleState()} keywords={["blocker"]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-json"));

    const report = JSON.parse(await downloadedText());

    expect(report.keywords).toEqual(["blocker"]);
    expect(report.keywordGroups[0].keyword).toBe("blocker");
  });

  it("revokes the object URL after the download starts", async () => {
    vi.useFakeTimers();
    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    // Not revoked synchronously: some browsers cancel a download whose blob URL
    // is released in the same tick as the click that started it.
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.runAllTimers();

    expect(revokeObjectURL).toHaveBeenCalledWith(BLOB_URL);
  });

  it("closes the menu after a format is chosen", () => {
    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect(screen.queryByTestId("export-menu")).toBeNull();
  });

  it("closes on Escape without downloading", () => {
    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByTestId("export-menu")).toBeNull();
    expect(clicks).toHaveLength(0);
  });

  it("closes when the pointer goes down outside it", () => {
    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.pointerDown(document.body);

    expect(screen.queryByTestId("export-menu")).toBeNull();
  });

  it("stays open when the pointer goes down inside it", () => {
    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.pointerDown(screen.getByTestId("export-menu"));

    expect(screen.getByTestId("export-menu")).toBeTruthy();
  });

  it("names the file for the local day when no status has arrived", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 6, 15, 9, 30));

    render(<ExportMenu state={initialState} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect(clicks[0].download).toBe("meeting-unknown-2026-07-15.md");
  });

  it("keeps a hostile bot id out of the filename", () => {
    const state = stateWith({
      ...sampleState(),
      botId: "../../etc/passwd bot",
      statuses: [
        { code: "done", subCode: null, updatedAt: "2026-07-31T18:04:00Z" },
      ],
    });

    render(<ExportMenu state={state} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect(clicks[0].download).toBe("meeting-etc-passwd-bot-2026-07-31.md");
    expect(clicks[0].download).not.toContain("/");
    expect(clicks[0].download).not.toContain("..");
  });

  it("surfaces an inline error instead of throwing", () => {
    createObjectURL.mockImplementation(() => {
      throw new Error("blobs are unavailable");
    });

    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    const error = screen.getByTestId("export-error");

    expect(error.textContent).toContain("Could not build the export");
    expect(error.getAttribute("role")).toBe("alert");
    expect(clicks).toHaveLength(0);
  });

  it("clears a previous error once an export succeeds", () => {
    createObjectURL.mockImplementationOnce(() => {
      throw new Error("transient");
    });

    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect(screen.getByTestId("export-error")).toBeTruthy();

    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect(screen.queryByTestId("export-error")).toBeNull();
  });

  it("leaves no anchor behind in the document", () => {
    render(<ExportMenu state={sampleState()} keywords={[]} />);
    openMenu();
    fireEvent.click(screen.getByTestId("export-markdown"));

    expect(document.querySelectorAll("a[download]")).toHaveLength(0);
  });
});
