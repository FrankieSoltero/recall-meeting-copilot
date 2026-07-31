"use client";

/**
 * Take the meeting with you: a small `Export` menu offering the report as
 * Markdown (for a human) or JSON (for a machine).
 *
 * Entirely client-side, and that is the design rather than a shortcut. The
 * browser is already holding the fully folded `MeetingState` — the same object
 * every pane on this page renders from — so a server round-trip would spend a
 * request rebuilding what the caller already has. It also means export needs no
 * new route and no auth decision, and works identically for a live call, a
 * finished call and a `replay-*` session.
 *
 * All the substance lives upstream in `buildMeetingReport` and
 * `renderReportMarkdown`, both pure and separately tested. This component owns
 * only the three things that genuinely need a DOM: the menu, the Blob, and the
 * anchor click that becomes a download.
 */

import { useEffect, useRef, useState } from "react";

import { renderReportMarkdown } from "../lib/meeting/report-markdown";
import { buildMeetingReport } from "../lib/meeting/report";
import type { MeetingState } from "../lib/meeting/types";

export type ExportMenuProps = {
  /** The folded meeting, exactly as the rest of the page renders it. */
  state: MeetingState;
  /**
   * The keyword list currently on screen. Passing anything else would ship a
   * report categorised differently from the page it was exported from.
   */
  keywords: string[];
};

/** Anything outside this set is replaced in a filename. */
const UNSAFE_FILENAME_CHARS = /[^a-zA-Z0-9._-]+/g;

/**
 * Reduces a bot id to something safe to hand to a browser as a filename.
 *
 * `botId` reaches this component from webhook data via the meeting state, so it
 * is untrusted: path separators and dot segments are collapsed rather than
 * trusted to be harmless, and leading dots are stripped so an id can never
 * produce a hidden file. Recall's real ids survive unchanged.
 */
function safeFilenamePart(value: string): string {
  const cleaned = value
    .replace(UNSAFE_FILENAME_CHARS, "-")
    .replace(/\.+/g, ".")
    .replace(/^[.-]+|[.-]+$/g, "");

  return cleaned === "" ? "unknown" : cleaned;
}

/**
 * Today as `YYYY-MM-DD` in the LOCAL timezone — used only when the meeting has
 * no status to date it by. Local rather than UTC because the only consumer is a
 * human scanning their downloads folder, and `toISOString()` would name
 * yesterday's file for anyone west of UTC during their evening.
 */
function localToday(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Hands `contents` to the browser as a download.
 *
 * The anchor is created, clicked and removed rather than rendered, because it
 * only exists for the duration of one click and a rendered one would be a
 * focusable element in the tab order pointing at a stale blob.
 */
function triggerDownload(
  filename: string,
  contents: string,
  mediaType: string,
): void {
  const url = URL.createObjectURL(new Blob([contents], { type: mediaType }));

  try {
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    // Revoked on the next tick, never in this one: the click starts the
    // download asynchronously, and releasing the blob in the same tick cancels
    // it in some browsers. Deferring also guarantees the URL is released even
    // if the click threw, which is what keeps repeated exports from leaking.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function ExportMenu({ state, keywords }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Escape and outside-pointer dismissal are wired only while the menu is open,
  // so a page with a closed menu carries no document-level listeners at all.
  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    function onPointerDown(event: PointerEvent) {
      const target = event.target;

      if (
        target instanceof Node &&
        containerRef.current?.contains(target) === true
      ) {
        return;
      }

      setOpen(false);
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  /**
   * Builds and downloads the report in one format.
   *
   * The report is built HERE rather than on every render: it walks the whole
   * transcript, and the state it walks changes on every webhook during a live
   * call. Nobody needs a report that is not being downloaded.
   */
  function exportAs(format: "markdown" | "json") {
    setOpen(false);

    try {
      const report = buildMeetingReport(state, keywords);
      const stem = `meeting-${safeFilenamePart(report.botId)}-${
        report.date ?? localToday()
      }`;

      if (format === "markdown") {
        triggerDownload(
          `${stem}.md`,
          renderReportMarkdown(report),
          "text/markdown;charset=utf-8",
        );
      } else {
        triggerDownload(
          `${stem}.json`,
          `${JSON.stringify(report, null, 2)}\n`,
          "application/json;charset=utf-8",
        );
      }

      setFailed(false);
    } catch {
      // A failed export is a footnote, not a page-breaking event: the meeting
      // itself is still streaming behind this menu, so the failure is reported
      // in place rather than allowed to reach an error boundary.
      setFailed(true);
    }
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-testid="export-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        className="flex items-center gap-1.5 rounded-[5px] border border-edge px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-ink-2"
      >
        Export
        <span aria-hidden="true" className="text-[9px] text-ink-2">
          &#9662;
        </span>
      </button>

      {open ? (
        <div
          role="menu"
          data-testid="export-menu"
          aria-label="Export format"
          // Right-aligned: the menu sits at the end of the vitals row, so
          // opening leftwards keeps it inside the panel instead of off-screen.
          className="absolute right-0 z-10 mt-1 flex min-w-40 flex-col overflow-hidden rounded-[6px] border border-edge bg-panel shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="export-markdown"
            onClick={() => exportAs("markdown")}
            className="px-3 py-2 text-left text-xs text-ink transition-colors hover:bg-grid"
          >
            Markdown
            <span className="ml-1 font-mono text-[10px] text-ink-2">.md</span>
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="export-json"
            onClick={() => exportAs("json")}
            className="border-t border-edge px-3 py-2 text-left text-xs text-ink transition-colors hover:bg-grid"
          >
            JSON
            <span className="ml-1 font-mono text-[10px] text-ink-2">.json</span>
          </button>
        </div>
      ) : null}

      {failed ? (
        <p
          role="alert"
          data-testid="export-error"
          style={{ color: "var(--color-flag)" }}
          className="absolute right-0 mt-1 text-[11px] whitespace-nowrap"
        >
          Could not build the export
        </p>
      ) : null}
    </div>
  );
}
