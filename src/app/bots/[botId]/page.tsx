"use client";

/**
 * Live meeting page for one bot.
 *
 * A client component by necessity: the whole page is driven by an `EventSource`
 * subscription, which only exists in the browser. Next.js 15+ passes `params` as
 * a Promise, so it is unwrapped with `use()` rather than destructured directly.
 */

import { use, useState } from "react";

import { ChatFeed } from "../../../components/ChatFeed";
import { KeywordPanel } from "../../../components/KeywordPanel";
import { ParticipantTimeline } from "../../../components/ParticipantTimeline";
import { PostCallPanel } from "../../../components/PostCallPanel";
import { StatusTimeline } from "../../../components/StatusTimeline";
import { TalkTimeMeter } from "../../../components/TalkTimeMeter";
import { TranscriptPane } from "../../../components/TranscriptPane";
import { DEFAULT_KEYWORDS } from "../../../lib/insights/keywords";
import { useMeeting } from "../../../lib/meeting/use-meeting";

function ConnectionIndicator({ connected }: { connected: boolean }) {
  return (
    <span
      data-testid="connection-indicator"
      className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400"
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 rounded-full ${
          connected
            ? "bg-emerald-500"
            : "bg-zinc-400 dark:bg-zinc-600"
        }`}
      />
      {connected ? "Live" : "Disconnected"}
    </span>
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
  // transcript highlights read the same array: one owner keeps the panel's hits
  // and the transcript's highlights from ever disagreeing. Session-scoped by
  // design — nothing is persisted, so every visit starts from the defaults.
  const [keywords, setKeywords] = useState<string[]>(DEFAULT_KEYWORDS);

  return (
    <main className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Meeting
          <span className="ml-2 font-mono text-xs font-normal text-zinc-500 dark:text-zinc-400">
            {botId}
          </span>
        </h1>
        <ConnectionIndicator connected={connected} />
      </div>

      {/*
        Transcript is the primary stream and keeps the tall column; the passive
        panes stack alongside it on wide screens and fall under it on narrow
        ones, where a side rail would squeeze the transcript unreadably.
      */}
      <div className="grid gap-4 lg:h-[70vh] lg:grid-cols-3">
        {/*
          The main column flips from live to post-call once a terminal bot
          status arrives: the live transcript's job is done, and the recording +
          full transcript take its place. The side rail keeps working either
          way, so the session's analytics survive the flip.
        */}
        <div className="h-[60vh] min-h-0 lg:col-span-2 lg:h-full">
          {state.ended ? (
            <PostCallPanel state={state} botId={botId} />
          ) : (
            <TranscriptPane
              utterances={state.utterances}
              partial={state.partial}
              keywords={keywords}
            />
          )}
        </div>

        <div className="flex min-h-0 flex-col gap-4 lg:h-full lg:overflow-y-auto">
          {/*
            Status sits at the top of the rail because its banners are calls to
            action ("let the bot in", "the host denied recording") that are
            worthless once scrolled past.
          */}
          <StatusTimeline statuses={state.statuses} />
          <KeywordPanel
            utterances={state.utterances}
            keywords={keywords}
            onKeywordsChange={setKeywords}
          />
          <TalkTimeMeter
            talkTimeSeconds={state.talkTimeSeconds}
            participants={state.participants}
            utterances={state.utterances}
          />
          <ParticipantTimeline participants={state.participants} />
          <ChatFeed chat={state.chat} />
        </div>
      </div>
    </main>
  );
}
