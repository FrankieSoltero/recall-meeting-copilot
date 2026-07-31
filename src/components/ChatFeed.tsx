"use client";

/**
 * Meeting chat feed: one row per message, in arrival order.
 *
 * Rendered as its own section beneath the participant timeline so that chat
 * never competes with the transcript for the reader's attention — it is
 * context, not the primary stream.
 */

import { formatTimestamp, speakerName } from "../lib/meeting/format";
import { speakerColorVar } from "../lib/meeting/speaker-color";
import type { ChatMessage } from "../lib/meeting/types";

export type ChatFeedProps = {
  /** Chat messages, oldest first. */
  chat: ChatMessage[];
};

export function ChatFeed({ chat }: ChatFeedProps) {
  return (
    <section
      aria-label="Chat"
      className="rounded-[7px] border border-edge bg-panel"
    >
      <h2 className="border-b border-edge px-4 py-2.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
        Chat
      </h2>

      {chat.length === 0 ? (
        <p
          data-testid="chat-empty"
          className="px-4 py-6 text-center text-sm text-ink-2"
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
                <span
                  aria-hidden="true"
                  style={{
                    backgroundColor: speakerColorVar(message.participant.id),
                  }}
                  className="h-1.5 w-1.5 shrink-0 self-center rounded-full"
                />
                <span className="font-medium text-ink">
                  {speakerName(message.participant)}
                </span>
                <span className="font-mono text-[11px] text-ink-2">
                  {formatTimestamp(message.relativeTs)}
                </span>
              </div>
              <p className="text-sm break-words text-ink-2">
                {message.message}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
