/**
 * Schemas and normalizers for Recall.ai webhook payloads.
 *
 * Two families of payload arrive from Recall:
 *  - real-time events (`transcript.*`, `participant_events.*`) delivered to the
 *    real-time endpoint, and
 *  - bot status-change events (`bot.*`) delivered to the status webhook.
 *
 * Both are normalized into a single `MeetingEvent` union so the rest of the app
 * never touches Recall's wire shape. External payloads are validated with
 * permissive (`.passthrough()`) schemas: Recall may add fields at any time, and
 * an unexpected field must never break ingestion. Anything we cannot recognise
 * or validate is logged and skipped — normalizers never throw.
 *
 * Timestamps: all normalized real-time timestamps are SECONDS RELATIVE TO
 * RECORDING START (Recall's `relative` values). Status events keep Recall's
 * ISO-8601 `updated_at` string as-is.
 */

import { z } from "zod";

/** A meeting attendee as identified by the conferencing platform. */
export type Participant = {
  id: number;
  name: string | null;
  isHost: boolean | null;
};

/** A single transcribed word. `start`/`end` are seconds from recording start. */
export type Word = {
  text: string;
  /** Seconds from recording start. */
  start: number;
  /** Seconds from recording start; `null` while a partial is still open. */
  end: number | null;
};

/** Normalized, transport-agnostic meeting event. */
export type MeetingEvent =
  | {
      kind: "status";
      botId: string;
      /** Status code — the event name minus its `bot.` prefix. */
      code: string;
      subCode: string | null;
      /** ISO-8601 timestamp, as sent by Recall. */
      updatedAt: string;
    }
  | {
      kind: "transcript";
      botId: string;
      /** `false` for `transcript.partial_data` (interim) results. */
      final: boolean;
      participant: Participant;
      words: Word[];
    }
  | {
      kind: "participant";
      botId: string;
      action: "join" | "leave" | "chat";
      participant: Participant;
      /** Seconds from recording start. */
      relativeTs: number;
      /** Chat text for `action: "chat"`; `null` otherwise. */
      message: string | null;
    };

/* -------------------------------------------------------------------------- */
/* Wire schemas                                                               */
/* -------------------------------------------------------------------------- */

const botSchema = z.object({ id: z.string() }).passthrough();

const participantSchema = z
  .object({
    id: z.number(),
    name: z.string().nullish(),
    is_host: z.boolean().nullish(),
  })
  .passthrough();

// Recall also sends a sibling `absolute` ISO-8601 string; it is deliberately
// left unvalidated (carried through by `.passthrough()`) because normalized
// real-time timestamps are relative-only.
const relativeTimestampSchema = z.object({ relative: z.number() }).passthrough();

const wordSchema = z
  .object({
    text: z.string(),
    start_timestamp: relativeTimestampSchema,
    end_timestamp: relativeTimestampSchema.nullish(),
  })
  .passthrough();

/** `transcript.data` / `transcript.partial_data`. */
const transcriptEventSchema = z
  .object({
    data: z
      .object({
        data: z
          .object({
            words: z.array(wordSchema),
            participant: participantSchema,
          })
          .passthrough(),
        bot: botSchema,
      })
      .passthrough(),
  })
  .passthrough();

/**
 * `participant_events.join` / `.leave` / `.chat_message`.
 *
 * The chat text nesting (`data.data.data.text`) was confirmed correct against a
 * live Recall `participant_events.chat_message` payload during the Task 18 live
 * smoke; it is optional here so join/leave — which carry no inner `data` —
 * validate against the same schema.
 */
const participantEventSchema = z
  .object({
    data: z
      .object({
        data: z
          .object({
            participant: participantSchema,
            timestamp: relativeTimestampSchema,
            data: z
              .object({ text: z.string().nullish() })
              .passthrough()
              .nullish(),
          })
          .passthrough(),
        bot: botSchema,
      })
      .passthrough(),
  })
  .passthrough();

/** `bot.*` status change. */
const statusEventSchema = z
  .object({
    event: z.string(),
    data: z
      .object({
        data: z
          .object({
            // Mirrors the event-name suffix; the event name is authoritative.
            code: z.string().nullish(),
            sub_code: z.string().nullish(),
            updated_at: z.string(),
          })
          .passthrough(),
        bot: botSchema,
      })
      .passthrough(),
  })
  .passthrough();

/** Minimal envelope used only to read the discriminator. */
const envelopeSchema = z.object({ event: z.string() }).passthrough();

const STATUS_EVENT_PREFIX = "bot.";

const PARTICIPANT_ACTIONS = {
  "participant_events.join": "join",
  "participant_events.leave": "leave",
  "participant_events.chat_message": "chat",
} as const satisfies Record<
  string,
  Extract<MeetingEvent, { kind: "participant" }>["action"]
>;

/* -------------------------------------------------------------------------- */
/* Normalizers                                                                */
/* -------------------------------------------------------------------------- */

function toParticipant(raw: z.infer<typeof participantSchema>): Participant {
  return {
    id: raw.id,
    name: raw.name ?? null,
    isHost: raw.is_host ?? null,
  };
}

function toWord(raw: z.infer<typeof wordSchema>): Word {
  return {
    text: raw.text,
    start: raw.start_timestamp.relative,
    end: raw.end_timestamp?.relative ?? null,
  };
}

/**
 * Normalize a real-time webhook body (`transcript.*`, `participant_events.*`).
 *
 * @returns the normalized event, or `null` for unknown/unsupported event types
 *          and for payloads that fail validation. Never throws.
 */
export function normalizeRealtimeEvent(body: unknown): MeetingEvent | null {
  const envelope = envelopeSchema.safeParse(body);
  if (!envelope.success) {
    console.warn("[recall] skipping unrecognizable real-time payload");
    return null;
  }

  const eventName = envelope.data.event;

  if (eventName === "transcript.data" || eventName === "transcript.partial_data") {
    const parsed = transcriptEventSchema.safeParse(body);
    if (!parsed.success) {
      console.warn(`[recall] skipping malformed ${eventName} payload`);
      return null;
    }
    const { data, bot } = parsed.data.data;
    return {
      kind: "transcript",
      botId: bot.id,
      final: eventName === "transcript.data",
      participant: toParticipant(data.participant),
      words: data.words.map(toWord),
    };
  }

  // `Object.hasOwn`, never `in`: the event name is attacker-controlled webhook
  // input, and `in` would match inherited prototype keys ("toString",
  // "constructor", …), yielding an `action` that is a function rather than one
  // of the three literals.
  if (Object.hasOwn(PARTICIPANT_ACTIONS, eventName)) {
    const action = PARTICIPANT_ACTIONS[eventName as keyof typeof PARTICIPANT_ACTIONS];
    const parsed = participantEventSchema.safeParse(body);
    if (!parsed.success) {
      console.warn(`[recall] skipping malformed ${eventName} payload`);
      return null;
    }
    const { data, bot } = parsed.data.data;
    return {
      kind: "participant",
      botId: bot.id,
      action,
      participant: toParticipant(data.participant),
      relativeTs: data.timestamp.relative,
      message: action === "chat" ? (data.data?.text ?? null) : null,
    };
  }

  console.warn(`[recall] skipping unsupported real-time event: ${eventName}`);
  return null;
}

/**
 * Normalize a bot status-change webhook body (`bot.*`).
 *
 * @returns the normalized status event, or `null` for non-`bot.*` events and for
 *          payloads that fail validation. Never throws.
 */
export function normalizeStatusEvent(body: unknown): MeetingEvent | null {
  const envelope = envelopeSchema.safeParse(body);
  if (!envelope.success) {
    console.warn("[recall] skipping unrecognizable status payload");
    return null;
  }

  const eventName = envelope.data.event;
  if (!eventName.startsWith(STATUS_EVENT_PREFIX)) {
    console.warn(`[recall] skipping non-status event: ${eventName}`);
    return null;
  }

  const parsed = statusEventSchema.safeParse(body);
  if (!parsed.success) {
    console.warn(`[recall] skipping malformed ${eventName} payload`);
    return null;
  }

  const { data, bot } = parsed.data.data;
  return {
    kind: "status",
    botId: bot.id,
    code: eventName.slice(STATUS_EVENT_PREFIX.length),
    subCode: data.sub_code ?? null,
    updatedAt: data.updated_at,
  };
}
