import { describe, expect, it, vi } from "vitest";

import { normalizeRealtimeEvent, normalizeStatusEvent } from "./events";

import botInCallRecording from "../../../fixtures/raw/bot.in_call_recording.json";
import participantChatMessage from "../../../fixtures/raw/participant_events.chat_message.json";
import participantJoin from "../../../fixtures/raw/participant_events.join.json";
import participantLeave from "../../../fixtures/raw/participant_events.leave.json";
import transcriptFinal from "../../../fixtures/raw/transcript.data.json";
import transcriptPartial from "../../../fixtures/raw/transcript.partial_data.json";

const BOT_ID = "bd7f2c58-1e94-4a02-b6d3-77e8f9a0b1c2";

describe("normalizeRealtimeEvent", () => {
  it("normalizes a final transcript event", () => {
    const event = normalizeRealtimeEvent(transcriptFinal);

    expect(event).toEqual({
      kind: "transcript",
      botId: BOT_ID,
      final: true,
      participant: { id: 100, name: "Ada Lovelace", isHost: true },
      words: [
        { text: "Good", start: 12.34, end: 12.61 },
        { text: "morning", start: 12.61, end: 13.08 },
        { text: "everyone.", start: 13.08, end: 13.72 },
      ],
    });
  });

  it("normalizes a partial transcript event with final:false and null word ends", () => {
    const event = normalizeRealtimeEvent(transcriptPartial);

    expect(event).toEqual({
      kind: "transcript",
      botId: BOT_ID,
      final: false,
      participant: { id: 101, name: "Grace Hopper", isHost: false },
      words: [
        { text: "Let's", start: 41.02, end: null },
        { text: "review", start: 41.35, end: null },
      ],
    });
  });

  it("normalizes a participant join event", () => {
    const event = normalizeRealtimeEvent(participantJoin);

    expect(event).toEqual({
      kind: "participant",
      botId: BOT_ID,
      action: "join",
      participant: { id: 101, name: "Grace Hopper", isHost: false },
      relativeTs: 7.5,
      message: null,
    });
  });

  it("normalizes a participant leave event", () => {
    const event = normalizeRealtimeEvent(participantLeave);

    expect(event).toEqual({
      kind: "participant",
      botId: BOT_ID,
      action: "leave",
      participant: { id: 102, name: "Alan Turing", isHost: false },
      relativeTs: 873.25,
      message: null,
    });
  });

  it("normalizes a chat message event with the message text populated", () => {
    const event = normalizeRealtimeEvent(participantChatMessage);

    expect(event).toEqual({
      kind: "participant",
      botId: BOT_ID,
      action: "chat",
      participant: { id: 100, name: "Ada Lovelace", isHost: true },
      relativeTs: 312.75,
      message: "Sharing the rollout doc in the chat now.",
    });
  });

  it("returns null and logs, without throwing, for an unknown event type", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    let event: unknown;
    expect(() => {
      event = normalizeRealtimeEvent({
        event: "audio_mixed_raw.data",
        data: { bot: { id: BOT_ID, metadata: {} } },
      });
    }).not.toThrow();

    expect(event).toBeNull();
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });

  it("returns null, without throwing, for a garbage payload", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    let event: unknown;
    expect(() => {
      event = normalizeRealtimeEvent({ foo: 1 });
    }).not.toThrow();

    expect(event).toBeNull();

    warn.mockRestore();
  });

  it.each(["toString", "constructor", "hasOwnProperty", "__proto__"])(
    "treats the prototype key %j as an unknown event and returns null",
    (protoKey) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      // An otherwise-valid participant envelope: only the event name is hostile,
      // so nothing but the dispatch lookup can reject it.
      const body = {
        ...participantJoin,
        event: protoKey,
      };

      let event: unknown;
      expect(() => {
        event = normalizeRealtimeEvent(body);
      }).not.toThrow();

      expect(event).toBeNull();
      expect(warn).toHaveBeenCalled();

      warn.mockRestore();
    },
  );
});

describe("normalizeStatusEvent", () => {
  it("normalizes a bot status event", () => {
    const event = normalizeStatusEvent(botInCallRecording);

    expect(event).toEqual({
      kind: "status",
      botId: BOT_ID,
      code: "in_call_recording",
      subCode: null,
      updatedAt: "2026-07-30T12:00:00Z",
    });
  });

  it("returns null, without throwing, for a non-bot.* event", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    let event: unknown;
    expect(() => {
      event = normalizeStatusEvent(transcriptFinal);
    }).not.toThrow();

    expect(event).toBeNull();

    warn.mockRestore();
  });

  it("returns null, without throwing, for a garbage payload", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    let event: unknown;
    expect(() => {
      event = normalizeStatusEvent({ foo: 1 });
    }).not.toThrow();

    expect(event).toBeNull();

    warn.mockRestore();
  });
});
