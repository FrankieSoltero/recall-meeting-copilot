/**
 * Pure reducer that folds normalized `MeetingEvent`s into a `MeetingState`.
 *
 * The same function runs on the server (folding the stored event log) and in
 * the browser (folding the live stream), so it must stay pure, deterministic
 * and free of platform APIs: no clocks, no randomness, no I/O. Inputs are never
 * mutated — every branch returns a new state with fresh copies of the
 * collections it touches, so previously returned states remain valid snapshots.
 */

import type { MeetingEvent, Participant, Word } from "../recall/events";
import { initialState } from "./types";
import type {
  ChatMessage,
  MeetingState,
  ParticipantActivity,
  StatusEntry,
  Utterance,
} from "./types";

export { initialState };
export type {
  ChatMessage,
  MeetingState,
  ParticipantActivity,
  StatusEntry,
  Utterance,
};

/** Bot status codes after which no further meeting activity is expected. */
const TERMINAL_STATUS_CODES: ReadonlySet<string> = new Set([
  "done",
  "fatal",
  "call_ended",
]);

/**
 * Builds an utterance from a transcript event's words.
 *
 * `end` falls back to the last word's `start`, because Recall omits the end
 * timestamp on words that were still open when the segment was cut.
 */
function toUtterance(participant: Participant, words: Word[]): Utterance {
  const first = words[0];
  const last = words[words.length - 1];
  const start = first.start;

  return {
    id: `${participant.id}-${start}`,
    participant,
    text: words.map((wordItem) => wordItem.text).join(" "),
    start,
    end: last.end ?? last.start,
  };
}

/**
 * Appends a join/leave to the participant's timeline, creating the entry on
 * first sight. A participant is identified by `id` only, so a rejoin extends
 * the existing timeline instead of adding a second entry.
 */
function withParticipantEvent(
  participants: ParticipantActivity[],
  participant: Participant,
  action: "join" | "leave",
  relativeTs: number,
): ParticipantActivity[] {
  const index = participants.findIndex(
    (activity) => activity.participant.id === participant.id,
  );

  if (index === -1) {
    return [...participants, { participant, events: [{ action, relativeTs }] }];
  }

  const existing = participants[index];
  const updated: ParticipantActivity = {
    participant: existing.participant,
    events: [...existing.events, { action, relativeTs }],
  };

  return participants.map((activity, i) => (i === index ? updated : activity));
}

/**
 * Inserts a status entry so the list stays ordered by `updatedAt` ascending.
 *
 * Recall's status webhooks do NOT arrive in chronological order (observed live:
 * `in_waiting_room` delivered before the `joining_call` that preceded it), which
 * made the UI's "latest status" wrong. Ordering here — rather than in a view —
 * keeps the server snapshot and the browser fold identical.
 *
 * `updatedAt` is ISO-8601 UTC with fixed-width fields, so a lexicographic
 * compare is a correct chronological compare. The scan walks back from the end
 * only past entries strictly newer than the incoming one, so equal timestamps
 * keep arrival order (stable) and the common in-order case is O(1).
 */
function withStatusEntry(
  statuses: StatusEntry[],
  entry: StatusEntry,
): StatusEntry[] {
  let index = statuses.length;
  while (index > 0 && statuses[index - 1].updatedAt > entry.updatedAt) {
    index -= 1;
  }

  if (index === statuses.length) return [...statuses, entry];

  return [...statuses.slice(0, index), entry, ...statuses.slice(index)];
}

/**
 * Folds one event into the meeting state.
 *
 * @returns a new state; `state` itself is never modified. Events that carry no
 *          information (an empty transcript) and final transcripts that were
 *          already applied (Recall may redeliver) return `state` unchanged.
 */
export function reduce(state: MeetingState, event: MeetingEvent): MeetingState {
  switch (event.kind) {
    case "transcript": {
      // Nothing to record, and no first/last word to read.
      if (event.words.length === 0) return state;

      const utterance = toUtterance(event.participant, event.words);

      if (!event.final) {
        return {
          ...state,
          partial: { participant: event.participant, text: utterance.text },
        };
      }

      // Redelivery of an already-applied final segment: dropping it here keeps
      // talk time from being double counted no matter how often Recall retries.
      if (state.utterances.some((existing) => existing.id === utterance.id)) {
        return state;
      }

      const participantId = event.participant.id;
      const previousTalkTime = state.talkTimeSeconds[participantId] ?? 0;

      return {
        ...state,
        utterances: [...state.utterances, utterance],
        partial: null,
        talkTimeSeconds: {
          ...state.talkTimeSeconds,
          [participantId]: previousTalkTime + (utterance.end - utterance.start),
        },
      };
    }

    case "participant": {
      if (event.action === "chat") {
        const message: ChatMessage = {
          participant: event.participant,
          // Chat text can be absent on a malformed payload; keep the message in
          // the timeline rather than dropping the fact that someone posted.
          message: event.message ?? "",
          relativeTs: event.relativeTs,
        };
        return { ...state, chat: [...state.chat, message] };
      }

      return {
        ...state,
        participants: withParticipantEvent(
          state.participants,
          event.participant,
          event.action,
          event.relativeTs,
        ),
      };
    }

    case "status": {
      const entry: StatusEntry = {
        code: event.code,
        subCode: event.subCode,
        updatedAt: event.updatedAt,
      };

      return {
        ...state,
        botId: state.botId ?? event.botId,
        statuses: withStatusEntry(state.statuses, entry),
        // `ended` is derived from the status CODE, never from list position, so
        // a late-arriving pre-terminal status cannot un-end a finished meeting.
        ended: state.ended || TERMINAL_STATUS_CODES.has(event.code),
      };
    }

    // Unreachable for a well-typed `MeetingEvent`, but reachable at runtime: a
    // hand-authored session file replayed through `POST /api/replay` can carry a
    // `kind` outside the union. Falling off the end of the switch would return
    // `undefined` and poison every subsequent fold, so an unknown event is
    // ignored instead.
    default:
      return state;
  }
}
