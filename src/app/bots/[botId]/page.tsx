"use client";

/**
 * Live meeting page for one bot.
 *
 * A client component by necessity: the whole page is driven by an `EventSource`
 * subscription, which only exists in the browser. Next.js 15+ passes `params` as
 * a Promise, so it is unwrapped with `use()` rather than destructured directly.
 *
 * Live and post-call are two different readings of the same session, so they get
 * two different primary columns:
 *
 *  - LIVE      — `MeetingTimeline`, one shared time axis carrying speech, chat
 *                and joins/leaves. The three single-stream panes it replaces
 *                (transcript / participants / chat) made the reader correlate
 *                separately-scrolling lists by eye to answer "what happened at
 *                the same moment?".
 *  - POST-CALL — `PostCallPanel`: the recording, the stats and the full
 *                transcript, which is what a finished meeting is read for.
 *
 * LAYOUT RULE — only UNBOUNDED content scrolls.
 *
 * The page used to stack the status list, the keyword panel and the talk-time
 * meter in a scrolling side rail. All three are bounded — they have a natural
 * finished height — so the rail's scrollbar bought nothing and cost everything:
 * talk time, the headline number of the whole product, sat below the fold. The
 * timeline meanwhile is the one thing that grows for the length of the meeting,
 * and it sat in a fixed column.
 *
 * So the bounded signals are hoisted into ONE full-width strip that is always
 * visible — `MeetingVitals`: identity, phase, talk-time share and counts on its
 * first row, the status stepper on its second — and the only scrolling region
 * left is the timeline's own body. The stepper had a full-width card of its own
 * for a while; two cards asking the same question ("how is this session doing
 * right now?") is a row of chrome charged to the one region that grows.
 *
 * The rail then went the same way: flags, participants and chat stacked three
 * panels deep, which is taller than a laptop viewport, so the page grew a
 * scrollbar of its own. They are now `ContextTabs` — one bounded panel, three
 * tabs — and the page fits the fold in both the live and post-call readings.
 */

import { use, useState } from "react";

import { ContextTabs } from "../../../components/ContextTabs";
import { MeetingTimeline } from "../../../components/MeetingTimeline";
import { PostCallPanel } from "../../../components/PostCallPanel";
import { StatusTimeline } from "../../../components/StatusTimeline";
import { TalkTimeMeter } from "../../../components/TalkTimeMeter";
import { DEFAULT_KEYWORDS, matchKeywords } from "../../../lib/insights/keywords";
import { formatDuration } from "../../../lib/meeting/format";
import {
  meetingPhase,
  meetingPhaseLabel,
  type MeetingPhase,
} from "../../../lib/meeting/phase";
import type { MeetingState } from "../../../lib/meeting/types";
import { useMeeting } from "../../../lib/meeting/use-meeting";

/**
 * Colour per phase. Only `recording` and `failed` earn a semantic colour — the
 * rest are neutral, so a coloured pill in the header always means something.
 */
const PHASE_COLOR: Record<MeetingPhase, string> = {
  connecting: "var(--color-ink-2)",
  waiting: "var(--color-ink-2)",
  recording: "var(--color-live)",
  ended: "var(--color-ink-2)",
  failed: "var(--color-flag)",
};

/**
 * What the MEETING is doing, derived from the bot's statuses.
 *
 * Deliberately not the SSE connection state: this pill used to read "Live"
 * whenever the socket was open, which meant a meeting that had ended an hour ago
 * still claimed to be live. See `src/lib/meeting/phase.ts`.
 */
function PhasePill({ statuses }: { statuses: MeetingState["statuses"] }) {
  const phase = meetingPhase(statuses);
  const color = PHASE_COLOR[phase];

  return (
    <span
      data-testid="meeting-phase"
      data-phase={phase}
      style={{ color }}
      className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.14em] uppercase"
    >
      <span
        aria-hidden="true"
        style={{ backgroundColor: color }}
        className={`h-1.5 w-1.5 rounded-full ${
          // The pulse is the one place motion carries meaning — and it is
          // redundant with the label, so `prefers-reduced-motion` can stop it.
          phase === "recording" ? "animate-pulse" : ""
        }`}
      />
      {meetingPhaseLabel(statuses)}
    </span>
  );
}

/**
 * Health of the event stream — a different question from the meeting's phase,
 * and a quieter one: it matters only when the answer is "no". Rendered small and
 * grey next to the pill rather than merged into it.
 */
function ConnectionIndicator({ connected }: { connected: boolean }) {
  return (
    <span
      data-testid="connection-indicator"
      data-connected={connected ? "true" : "false"}
      aria-live="polite"
      className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 lowercase"
    >
      {connected ? (
        <span className="sr-only">Event stream connected</span>
      ) : (
        <>
          <span
            aria-hidden="true"
            className="h-1 w-1 rounded-full bg-ink-2"
          />
          reconnecting&hellip;
        </>
      )}
    </span>
  );
}

/** `Math.max` that ignores the non-finite values webhook data can carry. */
function later(current: number, candidate: number): number {
  return Number.isFinite(candidate) && candidate > current ? candidate : current;
}

/**
 * How far into the meeting the data reaches, in seconds from recording start.
 *
 * Deliberately derived from the event streams rather than from a ticking clock:
 * every timestamp in `MeetingState` is already relative to recording start, so
 * the newest moment across speech, presence and chat IS the elapsed time. A
 * `setInterval` would re-render the whole page every second to animate a number
 * nobody is watching, and would drift away from the axis it sits above the
 * moment the stream stalls — showing 12:00 elapsed on a feed that died at 4:10.
 */
function elapsedSeconds(state: MeetingState): number {
  let latest = 0;

  for (const utterance of state.utterances) {
    latest = later(latest, utterance.start);
    latest = later(latest, utterance.end);
  }
  for (const activity of state.participants) {
    for (const event of activity.events) latest = later(latest, event.relativeTs);
  }
  for (const message of state.chat) latest = later(latest, message.relativeTs);

  return latest;
}

/** One compact stat: a quiet label over a mono value. */
function Stat({
  testId,
  label,
  value,
}: {
  testId: string;
  label: string;
  value: string;
}) {
  return (
    <div data-testid={testId} className="flex flex-col gap-0.5">
      <dt className="font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
        {label}
      </dt>
      {/* Mono so the three values stay a readable row as they change. */}
      <dd className="font-mono text-[13px] text-ink tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * The always-visible strip: who this is, what it is doing, who is talking, three
 * numbers — and, on a second row below a hairline, the bot's status stepper.
 * Bounded by construction, so it never needs a scrollbar.
 *
 * The stepper used to be a full-width panel of its own directly below this one.
 * Both rows answer "how is this session doing right now?", and a whole card of
 * chrome and padding spent on four dots was height taken from the timeline —
 * the one region on the page that genuinely grows. Folded in, it costs a
 * hairline and reads as the same thought continued.
 */
function MeetingVitals({
  botId,
  state,
  connected,
  keywords,
}: {
  botId: string;
  state: MeetingState;
  connected: boolean;
  keywords: string[];
}) {
  // Recomputed on render rather than cached in the reducer, for the same reason
  // as in `KeywordPanel`: the keyword list is user-editable, so the count has to
  // follow an edit without re-folding the event log.
  const flagCount = state.utterances.reduce(
    (total, utterance) => total + matchKeywords(utterance.text, keywords).length,
    0,
  );

  return (
    <section
      data-testid="meeting-vitals"
      aria-label="Meeting vitals"
      className="flex flex-col rounded-[7px] border border-edge bg-panel"
    >
      {/* Row 1 — identity, phase, talk-time share, counts. The padding lives
          here rather than on the card so row 2's hairline can run the full
          width of the panel instead of stopping short of both edges. */}
      <div className="flex flex-col gap-4 px-4 py-3 lg:flex-row lg:items-center lg:gap-6">
        <div className="flex min-w-0 flex-col gap-1 lg:w-52 lg:shrink-0">
          <h1 className="flex min-w-0 items-baseline gap-2 text-base font-semibold text-ink">
            Meeting
            {/* Bot ids are long and unbreakable; truncating keeps the header on
                one line instead of letting the page scroll sideways. */}
            <span className="truncate font-mono text-[11px] font-normal text-ink-2">
              {botId}
            </span>
          </h1>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PhasePill statuses={state.statuses} />
            <ConnectionIndicator connected={connected} />
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <TalkTimeMeter
            talkTimeSeconds={state.talkTimeSeconds}
            participants={state.participants}
            utterances={state.utterances}
          />
        </div>

        <dl className="flex shrink-0 gap-5">
          <Stat
            testId="meeting-elapsed"
            label="elapsed"
            value={formatDuration(elapsedSeconds(state))}
          />
          <Stat
            testId="meeting-utterance-count"
            label="utterances"
            value={String(state.utterances.length)}
          />
          <Stat
            testId="meeting-flag-count"
            label="flags"
            value={String(flagCount)}
          />
        </dl>
      </div>

      {/* Row 2 — the stepper, and the banners it lifts out ("let the bot in",
          "the host denied recording"). Calls to action are worthless once
          scrolled past, and here they sit inside the one strip that is always
          on screen. It brings its own hairline and padding. */}
      <StatusTimeline statuses={state.statuses} />
    </section>
  );
}

export default function Page({
  params,
}: {
  params: Promise<{ botId: string }>;
}) {
  const { botId } = use(params);
  const { state, connected } = useMeeting(botId);

  // The keyword list lives here rather than inside `KeywordPanel` because the
  // timeline highlights read the same array: one owner keeps the panel's hits
  // and the timeline's highlights from ever disagreeing. Session-scoped by
  // design — nothing is persisted, so every visit starts from the defaults.
  const [keywords, setKeywords] = useState<string[]>(DEFAULT_KEYWORDS);

  return (
    // From `lg` up the page is an INSTRUMENT, not a document: it is pinned to
    // the viewport so the columns inside absorb whatever height is left over
    // and nothing can push a total past the fold. `layout.tsx` makes its shell
    // a flex column with a fixed-size header row, so what's left for `<main>`
    // is exactly `h-full` of that remainder — no hardcoded pixel offset to
    // drift out of sync with the header. `min-h-0` is what lets this flex
    // child be SMALLER than its content instead of pushing the page; the
    // primary column and the rail both scroll inside themselves regardless.
    // Below `lg` neither class is active, the columns fall back to their own
    // `vh` heights, and the page scrolls like the stacked document it becomes.
    <main className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <MeetingVitals
        botId={botId}
        state={state}
        connected={connected}
        keywords={keywords}
      />

      {/*
        The last row, and the elastic one: `flex-1` hands it every pixel the two
        bounded strips above did not take, and `min-h-0` is what lets it be
        SMALLER than its content — without it a flex child refuses to shrink and
        the overflow lands on the page instead of inside the columns.
      */}
      <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-3">
        <div className="h-[60vh] min-h-0 lg:col-span-2 lg:h-full">
          {state.ended ? (
            <PostCallPanel state={state} botId={botId} />
          ) : (
            <MeetingTimeline state={state} keywords={keywords} />
          )}
        </div>

        {/*
          One tabbed panel, not a stack. Flags / People / Chat are three
          mutually exclusive readings of the same call, and stacking them made
          the rail taller than the viewport — which put the bottom pane below
          the fold and handed the page a scrollbar it must not have. Tabs keep
          the rail bounded whatever arrives on the wire.

          Both views get the same rail: during the call the axis already carries
          presence and chat, so the tabs are the place to interrogate one stream
          in isolation; once it ends the axis is gone and they are the only
          place that history is still readable.
        */}
        <div
          data-testid="meeting-rail"
          className="flex min-h-0 min-w-0 flex-col"
        >
          <ContextTabs
            state={state}
            keywords={keywords}
            onKeywordsChange={setKeywords}
          />
        </div>
      </div>
    </main>
  );
}
