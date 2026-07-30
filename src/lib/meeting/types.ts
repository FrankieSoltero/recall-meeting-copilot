/**
 * Shape of the derived meeting state.
 *
 * This module is intentionally dependency-free and isomorphic: the same state
 * is built on the server (event store) and replayed in the browser (live hook),
 * so nothing here may reach for Node or DOM APIs.
 *
 * Timestamps: every number in this file is SECONDS RELATIVE TO RECORDING START
 * (as normalized in `src/lib/recall/events.ts`). The single exception is
 * `StatusEntry.updatedAt`, which keeps Recall's ISO-8601 wall-clock string.
 */

import type { Participant } from "../recall/events";

/** A completed (final) transcript segment from a single speaker. */
export type Utterance = {
  /** `"${participant.id}-${start}"` — stable across redeliveries. */
  id: string;
  participant: Participant;
  /** Word texts joined with single spaces. */
  text: string;
  /** Seconds from recording start. */
  start: number;
  /** Seconds from recording start; falls back to the last word's `start`. */
  end: number;
};

/** Join/leave timeline for one participant. */
export type ParticipantActivity = {
  participant: Participant;
  events: { action: "join" | "leave"; relativeTs: number }[];
};

/** A message posted in the meeting chat. */
export type ChatMessage = {
  participant: Participant;
  message: string;
  /** Seconds from recording start. */
  relativeTs: number;
};

/**
 * One bot status change. The `statuses` list is kept sorted by `updatedAt`
 * ascending, NOT in arrival order: Recall does not deliver these
 * chronologically (see `reducer.withStatusEntry`).
 */
export type StatusEntry = {
  code: string;
  subCode: string | null;
  /** ISO-8601 timestamp, as sent by Recall. */
  updatedAt: string;
};

/** Everything the UI needs, derived purely from the event stream. */
export type MeetingState = {
  /** Adopted from the first status event; `null` until one arrives. */
  botId: string | null;
  statuses: StatusEntry[];
  utterances: Utterance[];
  /**
   * The in-flight (non-final) transcript.
   *
   * Deliberately a single last-writer-wins slot: with concurrent speakers the
   * most recent partial wins and the other is not shown. Accepted demo
   * limitation — a per-participant map is the follow-up.
   */
  partial: { participant: Participant; text: string } | null;
  participants: ParticipantActivity[];
  chat: ChatMessage[];
  /** Total speaking seconds, keyed by `Participant.id`. */
  talkTimeSeconds: Record<number, number>;
  /** `true` once a terminal bot status has been seen. */
  ended: boolean;
};

/**
 * The empty meeting — the reduce seed on both server and client.
 *
 * Frozen because this single object is shared by every session on the server:
 * an accidental in-place write would leak one meeting's state into all the
 * others. The reducer is already copy-on-write, so the freeze is a guard rail
 * that turns such a bug into an immediate throw instead of silent corruption.
 * (Shallow by design — the nested collections it seeds are replaced, never
 * mutated, by the reducer.)
 */
export const initialState: MeetingState = Object.freeze({
  botId: null,
  statuses: [],
  utterances: [],
  partial: null,
  participants: [],
  chat: [],
  talkTimeSeconds: {},
  ended: false,
});
