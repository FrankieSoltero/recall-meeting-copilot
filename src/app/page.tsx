/**
 * Home page: send a bot into a meeting, replay the recorded demo, or reopen a
 * meeting this process is already holding state for.
 *
 * Server component, and dynamic by necessity: `listBots()` reads the in-memory
 * store, so a prerendered version of this page would freeze an empty list at
 * build time and never show a live meeting.
 */

import Link from "next/link";

import { JoinForm } from "../components/JoinForm";
import { listBots } from "../lib/meeting/store";
import { startReplayAction } from "./actions";

export const dynamic = "force-dynamic";

/** Live/ended pill for one bot row. */
function StatusBadge({ ended }: { ended: boolean }) {
  const tone = ended
    ? "border-black/15 text-black/60 dark:border-white/20 dark:text-white/60"
    : "border-emerald-600/40 text-emerald-700 dark:border-emerald-400/40 dark:text-emerald-400";

  return (
    <span
      data-testid="bot-status-badge"
      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${tone}`}
    >
      {ended ? "Ended" : "Live"}
    </span>
  );
}

export default function Home() {
  const bots = listBots();

  return (
    <main className="flex flex-col gap-10">
      <section className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          Live meeting copilot
        </h1>
        <p data-testid="home-explainer" className="text-sm text-black/60 dark:text-white/60">
          Send a bot into a meeting to watch the transcript, speaking time and chat
          arrive live — or replay a recorded session to see it without a meeting.
        </p>

        <JoinForm />

        <form action={startReplayAction}>
          <button
            type="submit"
            className="rounded-md border border-black/15 px-4 py-2 text-sm font-medium transition-colors hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
          >
            Replay demo
          </button>
        </form>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-black/50 dark:text-white/50">
          Meetings
        </h2>

        {bots.length === 0 ? (
          <p
            data-testid="bot-list-empty"
            className="text-sm text-black/50 dark:text-white/50"
          >
            No meetings yet. Start a bot or replay the demo to see one here.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-black/10 rounded-md border border-black/10 dark:divide-white/10 dark:border-white/15">
            {bots.map((bot) => (
              <li
                key={bot.botId}
                data-testid="bot-row"
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="truncate font-mono text-sm">{bot.botId}</span>
                  <StatusBadge ended={bot.ended} />
                </div>
                <Link
                  href={`/bots/${bot.botId}`}
                  className="shrink-0 text-sm font-medium underline underline-offset-4 hover:no-underline"
                >
                  Open
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
