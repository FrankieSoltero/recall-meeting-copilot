"use client";

/**
 * The shared card chrome every context pane wears: a tokenised border/background
 * box with a rule-separated, uppercase mono heading.
 *
 * This markup was byte-identical in four panes (`ChatFeed`, `KeywordPanel`,
 * `ParticipantTimeline`, `MeetingTimeline`) — same radius, same border token,
 * same eight-class heading. Stating it once means a palette or density change is
 * one edit instead of four, and no pane can silently drift out of the set.
 *
 * DELIBERATELY NOT a general layout component. It renders exactly `<section>` >
 * `<h2>` + children and nothing else, because `ContextTabs` neutralises this
 * chrome with the direct-child selectors `[&>section]` and `[&>section>h2]` when
 * a pane is rendered inside the tab rail. Any extra wrapper element here would
 * break that override and the rail would render cards inside a card.
 *
 * `PostCallPanel`, `ContextTabs` and `StatusTimeline` are NOT built on this on
 * purpose: their headers carry a refresh button, a tablist, and nothing at all
 * respectively, so they share the box but not the heading contract.
 */

const PANEL_CLASS = "rounded-[7px] border border-edge bg-panel";

const HEADING_CLASS =
  "border-b border-edge px-4 py-2.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase";

export type PanelProps = {
  /** Accessible name for the section landmark. */
  label: string;
  /** Visible heading text; also what `ContextTabs` hides via `sr-only`. */
  title: string;
  /**
   * Extra classes for the section. Emitted BEFORE the base chrome so the
   * rendered class string is unchanged from the hand-written markup this
   * replaced — layout utilities first, chrome last.
   */
  className?: string;
  children: React.ReactNode;
};

export function Panel({ label, title, className, children }: PanelProps) {
  return (
    <section
      aria-label={label}
      className={
        className === undefined ? PANEL_CLASS : `${className} ${PANEL_CLASS}`
      }
    >
      <h2 className={HEADING_CLASS}>{title}</h2>
      {children}
    </section>
  );
}
