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
 * So the bounded signals are hoisted into two full-width strips that are always
 * visible — vitals (identity, phase, talk-time share, counts) and the status
 * stepper — and the only scrolling region left is the timeline's own body.
 */

import { use, useState } from "react";

import { ChatFeed } from "../../../components/ChatFeed";
import { KeywordPanel } from "../../../components/KeywordPanel";
import { MeetingTimeline } from "../../../components/MeetingTimeline";
import { ParticipantTimeline } from "../../../components/ParticipantTimeline";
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
 * The always-visible strip: who this is, what it is doing, who is talking, and
 * three numbers. Bounded by construction, so it never needs a scrollbar.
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
      className="flex flex-col gap-4 rounded-[7px] border border-edge bg-panel px-4 py-3 lg:flex-row lg:items-center lg:gap-6"
    >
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
    <main className="flex flex-col gap-4">
      <MeetingVitals
        botId={botId}
        state={state}
        connected={connected}
        keywords={keywords}
      />

      {/*
        Full width and directly under the vitals: the stepper's banners are calls
        to action ("let the bot in", "the host denied recording") that are
        worthless once scrolled past, and one row is all the height they need.
      */}
      <StatusTimeline statuses={state.statuses} />

      {/*
        `items-start` rather than a fixed row height: the primary column owns the
        height (and scrolls inside itself), while the rail keeps its natural one.
        A stretched rail with no scrollbar would spill its contents out of a
        fixed row on a short viewport.
      */}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="h-[60vh] min-h-0 lg:col-span-2 lg:h-[70vh]">
          {state.ended ? (
            <PostCallPanel state={state} botId={botId} />
          ) : (
            <MeetingTimeline state={state} keywords={keywords} />
          )}
        </div>

        <div
          data-testid="meeting-rail"
          className="flex min-w-0 flex-col gap-4"
        >
          <KeywordPanel
            utterances={state.utterances}
            keywords={keywords}
            onKeywordsChange={setKeywords}
          />

          {/*
            Presence and chat are ON the axis while the meeting runs, so
            repeating them in the rail would be duplication. Once the call is
            over the axis is gone — the post-call column is the recording and
            the full transcript — and these become the only place that history
            is still readable.
          */}
          {state.ended ? (
            <>
              <ParticipantTimeline participants={state.participants} />
              <ChatFeed chat={state.chat} />
            </>
          ) : null}
        </div>
      </div>
    </main>
  );
}
