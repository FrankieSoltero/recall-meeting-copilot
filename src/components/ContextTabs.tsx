"use client";

/**
 * The context rail: keyword flags, participants and chat as ONE tabbed panel.
 *
 * These three panes used to be stacked in the side rail, which pushed the page
 * past the fold — and the fold is exactly where a live meeting page cannot
 * afford to put anything, because the reader is watching, not scrolling. They
 * are also mutually exclusive readings ("what was flagged?", "who is here?",
 * "what did they type?"), so only one is ever wanted at a time. Tabs trade a
 * click for a page that never grows.
 *
 * COMPOSITION, NOT REWRITE — `KeywordPanel`, `ParticipantTimeline` and
 * `ChatFeed` are rendered unchanged, props and all. This component owns only
 * the tab strip, the selection state and the height bound. The children's own
 * panel chrome (border, background, heading) is neutralised in CSS from the
 * body wrapper below, so the group reads as one panel rather than a card inside
 * a card; nothing about the children themselves changes.
 *
 * HEIGHT — the container is `max-h` bounded, never a fixed height, so a short
 * pane stays short and only the body scrolls. From `lg` up the bound is the
 * grid cell the page hands it (`max-h-full`), which is the same elastic row the
 * primary column gets; below that it falls back to a viewport fraction. Either
 * way the rail can never be the thing that makes the PAGE scroll.
 */

import { useMemo, useRef, useState } from "react";

import { ChatFeed } from "./ChatFeed";
import { KeywordPanel } from "./KeywordPanel";
import { ParticipantTimeline } from "./ParticipantTimeline";
import { matchKeywords } from "../lib/insights/keywords";
import type { MeetingState } from "../lib/meeting/types";

export type ContextTabsProps = {
  /** The derived meeting state; every pane reads its stream from here. */
  state: MeetingState;
  /** Literal keywords to flag; matching is case-insensitive. */
  keywords: string[];
  /** Called with the complete next keyword list whenever the user edits it. */
  onKeywordsChange: (next: string[]) => void;
};

/** Tab order is fixed and meaningful: signal first, then who, then side-talk. */
const TABS = [
  { id: "flags", label: "Flags" },
  { id: "people", label: "People" },
  { id: "chat", label: "Chat" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const tabDomId = (id: TabId) => `context-tab-${id}`;
const panelDomId = (id: TabId) => `context-panel-${id}`;

/**
 * The count beside a label — a tab's whole reason to be clicked.
 *
 * A zero count still renders: hiding the tab would move the other tabs under
 * the reader's cursor the moment the first message arrives. It is muted
 * instead, so "nothing here yet" is legible without opening it.
 */
function TabCount({ id, count }: { id: TabId; count: number }) {
  const empty = count === 0;

  return (
    <span
      data-testid={`context-tab-count-${id}`}
      data-empty={empty ? "true" : "false"}
      style={{
        backgroundColor: empty
          ? "transparent"
          : "color-mix(in oklab, var(--color-ink-2) 14%, transparent)",
      }}
      className={`rounded-[4px] px-1 py-px font-mono text-[10px] tabular-nums ${
        empty ? "text-ink-2/60" : "text-ink-2"
      }`}
    >
      {count}
    </span>
  );
}

export function ContextTabs({
  state,
  keywords,
  onKeywordsChange,
}: ContextTabsProps) {
  const [selected, setSelected] = useState<TabId>("flags");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Recomputed on render rather than cached in the reducer, for the same reason
  // as in `KeywordPanel`: the keyword list is user-editable, so the badge has to
  // follow an edit without re-folding the event log.
  const flagCount = useMemo(
    () =>
      state.utterances.reduce(
        (total, utterance) =>
          total + matchKeywords(utterance.text, keywords).length,
        0,
      ),
    [state.utterances, keywords],
  );

  const counts: Record<TabId, number> = {
    flags: flagCount,
    people: state.participants.length,
    chat: state.chat.length,
  };

  /** Selects by index and follows with focus — roving tabIndex needs both. */
  function selectAt(index: number) {
    // Modulo keeps the ends wrapping, which is what the tabs pattern expects:
    // Right on the last tab returns to the first rather than dead-ending.
    const next = (index + TABS.length) % TABS.length;

    setSelected(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    switch (event.key) {
      case "ArrowRight":
        selectAt(index + 1);
        break;
      case "ArrowLeft":
        selectAt(index - 1);
        break;
      case "Home":
        selectAt(0);
        break;
      case "End":
        selectAt(TABS.length - 1);
        break;
      case "Enter":
      case " ":
        selectAt(index);
        break;
      default:
        return;
    }

    // Only reached for a key this component handled: Space would otherwise
    // scroll the page out from under the panel the user just opened.
    event.preventDefault();
  }

  return (
    <section
      data-testid="context-tabs"
      aria-label="Meeting context"
      className="flex max-h-[60vh] min-w-0 flex-col rounded-[7px] border border-edge bg-panel lg:max-h-full"
    >
      <div
        role="tablist"
        aria-label="Meeting context"
        data-testid="context-tablist"
        className="flex shrink-0 border-b border-edge"
      >
        {TABS.map((tab, index) => {
          const isSelected = tab.id === selected;

          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={tabDomId(tab.id)}
              data-testid={tabDomId(tab.id)}
              aria-selected={isSelected}
              aria-controls={panelDomId(tab.id)}
              // Roving tabIndex: Tab reaches the strip once, then the arrow
              // keys move within it — the whole point of the tabs pattern.
              tabIndex={isSelected ? 0 : -1}
              onClick={() => selectAt(index)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`relative flex items-center gap-1.5 px-3 py-2.5 font-mono text-[10px] tracking-[0.14em] uppercase transition-colors ${
                isSelected ? "text-ink" : "text-ink-2 hover:text-ink"
              }`}
            >
              {tab.label}
              <TabCount id={tab.id} count={counts[tab.id]} />
              {isSelected ? (
                // Sits ON the strip's bottom rule rather than under it, so the
                // selected tab reads as continuous with its body.
                <span
                  aria-hidden="true"
                  data-testid="context-tab-indicator"
                  style={{ backgroundColor: "var(--color-live)" }}
                  className="absolute inset-x-2 -bottom-px h-px"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/*
        `min-h-0` is what makes the bound real: without it a flex child refuses
        to shrink below its content and the overflow lands on the page instead.
        `[&_ol]:max-h-none` releases the panes' own `max-h-64` list caps so this
        body is the rail's ONE scroller — two nested scrollbars would strand
        rows behind the shorter of them while the outer still had room.
        The `[&>section]` rules strip the child pane's own card chrome (and mute
        its heading, which the tab label already states) so the group reads as
        one panel — styling only, no change to the children themselves.
      */}
      <div
        role="tabpanel"
        id={panelDomId(selected)}
        data-testid="context-tabpanel"
        aria-labelledby={tabDomId(selected)}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto [&_ol]:max-h-none [&>section>h2]:sr-only [&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent"
      >
        {selected === "flags" ? (
          <KeywordPanel
            utterances={state.utterances}
            keywords={keywords}
            onKeywordsChange={onKeywordsChange}
          />
        ) : null}
        {selected === "people" ? (
          <ParticipantTimeline participants={state.participants} />
        ) : null}
        {selected === "chat" ? <ChatFeed chat={state.chat} /> : null}
      </div>
    </section>
  );
}
