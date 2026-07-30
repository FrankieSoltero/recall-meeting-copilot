"use client";

/**
 * `useMeeting` — the browser half of the live meeting feed.
 *
 * The server folds the stored event log with `reduce`; this hook folds the SAME
 * events, arriving over SSE, with the SAME reducer. That is the whole point of
 * keeping `reduce` pure and isomorphic: there is one definition of meeting state
 * and the client cannot drift from the server.
 *
 * Reconnection is deliberately left to `EventSource`. The browser retries on its
 * own and echoes the last id it saw as `Last-Event-ID`, which the route uses to
 * resume at exactly the next event — so a hand-rolled retry loop would add
 * failure modes and buy nothing. Reducing a redelivered final utterance is a
 * no-op anyway (`reduce` dedupes by `Utterance.id`), so an overlapping resume
 * cannot double-count talk time.
 */

import { useEffect, useState } from "react";

import type { MeetingEvent } from "../recall/events";
import { initialState, reduce } from "./reducer";
import type { MeetingState } from "./types";

/** Parses one SSE `data:` payload; malformed frames are dropped, not thrown. */
function parseEvent(data: unknown): MeetingEvent | null {
  if (typeof data !== "string") return null;

  try {
    // The stream is our own route, but it is still network input: a truncated
    // or garbled frame must not tear down the transcript that is already there.
    return JSON.parse(data) as MeetingEvent;
  } catch {
    return null;
  }
}

/**
 * Subscribes to `/api/bots/:botId/events` and folds the stream into state.
 *
 * @param botId - the bot whose meeting to follow.
 * @returns the derived meeting state and whether the stream is currently open.
 */
export function useMeeting(botId: string): {
  state: MeetingState;
  connected: boolean;
} {
  const [state, setState] = useState<MeetingState>(initialState);
  const [connected, setConnected] = useState(false);
  const [streamedBotId, setStreamedBotId] = useState(botId);

  // A different bot is a different meeting: never fold its events onto the
  // previous bot's state. Reset during render rather than in an effect — React
  // discards the in-progress output and re-renders immediately, so no stale
  // transcript is ever painted (the effect equivalent flashes the old meeting).
  if (streamedBotId !== botId) {
    setStreamedBotId(botId);
    setState(initialState);
    setConnected(false);
  }

  useEffect(() => {
    const source = new EventSource(
      `/api/bots/${encodeURIComponent(botId)}/events`,
    );

    source.onopen = () => setConnected(true);

    source.onmessage = (message: MessageEvent) => {
      const event = parseEvent(message.data);
      if (event === null) return;
      // Functional update: messages can land faster than React re-renders, and
      // each fold must see the result of the previous one.
      setState((previous) => reduce(previous, event));
    };

    // `EventSource` reports both a dropped connection and a failed retry here
    // and keeps retrying by itself; the flag just drives the UI indicator.
    source.onerror = () => setConnected(false);

    return () => source.close();
  }, [botId]);

  return { state, connected };
}
