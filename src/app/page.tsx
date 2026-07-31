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

/**
 * Live/ended pill for one bot row.
 *
 * The dot carries the state as well as the word, because "Live" and "Ended"
 * differ only in a colour token that a colour-blind reader may not separate —
 * and the row is scanned, not read.
 */
function StatusBadge({ ended }: { ended: boolean }) {
  const color = ended ? "var(--color-ink-2)" : "var(--color-live)";

  return (
    <span
      data-testid="bot-status-badge"
      style={{ color }}
      className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] tracking-[0.14em] uppercase"
    >
      <span
        aria-hidden="true"
        style={{ backgroundColor: color }}
        className="h-1.5 w-1.5 rounded-full"
      />
      {ended ? "Ended" : "Live"}
    </span>
  );
}

export default function Home() {
  const bots = listBots();

  return (
    <main className="flex flex-col gap-8">
      <section className="flex max-w-2xl flex-col gap-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">
          Live meeting copilot
        </h1>
        <p data-testid="home-explainer" className="text-sm text-ink-2">
          Send a bot into a meeting to watch the transcript, speaking time and chat
          arrive live — or replay a recorded session to see it without a meeting.
        </p>

        <JoinForm />

        <form action={startReplayAction}>
          <button
            type="submit"
            className="rounded-[7px] border border-edge bg-panel px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink-2"
          >
            Replay demo
          </button>
        </form>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
          Meetings
        </h2>

        {bots.length === 0 ? (
          <p
            data-testid="bot-list-empty"
            className="rounded-[7px] border border-edge bg-panel px-3 py-4 text-center text-sm text-ink-2"
          >
            No meetings yet. Start a bot or replay the demo to see one here.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-edge overflow-hidden rounded-[7px] border border-edge bg-panel">
            {bots.map((bot) => (
              <li
                key={bot.botId}
                data-testid="bot-row"
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="truncate font-mono text-xs text-ink">
                    {bot.botId}
                  </span>
                  <StatusBadge ended={bot.ended} />
                </div>
                <Link
                  href={`/bots/${bot.botId}`}
                  className="shrink-0 rounded-[3px] text-xs font-medium text-ink underline underline-offset-4 hover:no-underline"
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
