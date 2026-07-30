"use client";

/**
 * Live meeting page for one bot.
 *
 * A client component by necessity: the whole page is driven by an `EventSource`
 * subscription, which only exists in the browser. Next.js 15+ passes `params` as
 * a Promise, so it is unwrapped with `use()` rather than destructured directly.
 */

import { use } from "react";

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

      <div className="h-[70vh]">
        <TranscriptPane
          utterances={state.utterances}
          partial={state.partial}
          keywords={DEFAULT_KEYWORDS}
        />
      </div>
    </main>
  );
}
