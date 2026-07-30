"use client";

/**
 * Meeting chat feed: one row per message, in arrival order.
 *
 * Rendered as its own section beneath the participant timeline so that chat
 * never competes with the transcript for the reader's attention — it is
 * context, not the primary stream.
 */

import type { ChatMessage } from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

export type ChatFeedProps = {
  /** Chat messages, oldest first. */
  chat: ChatMessage[];
};

/**
 * Formats seconds-from-recording-start as `m:ss`.
 *
 * Minutes are intentionally not wrapped at 60 — a 75-minute meeting reads
 * `75:04` rather than restarting, which is what a meeting timeline wants.
 */
function formatTimestamp(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(total / 60);

  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

/** Display name for a participant; platforms omit the name surprisingly often. */
function speakerName(participant: Participant): string {
  const name = participant.name?.trim();
  return name !== undefined && name !== "" ? name : `Speaker ${participant.id}`;
}

export function ChatFeed({ chat }: ChatFeedProps) {
  return (
    <section
      aria-label="Chat"
      className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
        Chat
      </h2>

      {chat.length === 0 ? (
        <p
          data-testid="chat-empty"
          className="px-4 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400"
        >
          No chat messages yet&hellip;
        </p>
      ) : (
        <ol className="flex max-h-64 flex-col gap-2 overflow-y-auto px-4 py-3">
          {chat.map((message, index) => (
            <li
              // Index is part of the key by necessity: chat carries no id, and
              // the same speaker can repeat a message within the same second.
              key={`${message.participant.id}-${message.relativeTs}-${index}`}
              data-testid="chat-row"
            >
              <div className="flex items-baseline gap-2 text-xs">
                <span className="font-medium text-zinc-700 dark:text-zinc-200">
                  {speakerName(message.participant)}
                </span>
                <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                  {formatTimestamp(message.relativeTs)}
                </span>
              </div>
              <p className="text-sm break-words text-zinc-800 dark:text-zinc-200">
                {message.message}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
