"use client";

/**
 * Meeting chat feed: one row per message, in arrival order.
 *
 * Rendered as its own section beneath the participant timeline so that chat
 * never competes with the transcript for the reader's attention — it is
 * context, not the primary stream.
 */

import { Panel } from "./Panel";
import { SpeakerDot } from "./SpeakerDot";
import { formatTimestamp, speakerName } from "../lib/meeting/format";
import type { ChatMessage } from "../lib/meeting/types";

export type ChatFeedProps = {
  /** Chat messages, oldest first. */
  chat: ChatMessage[];
};

export function ChatFeed({ chat }: ChatFeedProps) {
  return (
    <Panel label="Chat" title="Chat">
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
                <SpeakerDot participantId={message.participant.id} />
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
    </Panel>
  );
}
