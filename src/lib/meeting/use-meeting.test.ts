// @vitest-environment jsdom

/**
 * `useMeeting` is the browser half of the SSE contract, so the whole test file
 * runs against a stubbed `EventSource`: the real one is not implemented by jsdom
 * and would need a live server anyway. The stub records the URL it was opened
 * with and lets each test drive `open`/`message`/`error` by hand.
 */

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { MeetingEvent } from "../recall/events";
import { useMeeting } from "./use-meeting";

class MockEventSource {
  static instances: MockEventSource[] = [];

  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;

  constructor(readonly url: string) {
    MockEventSource.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }

  emitOpen(): void {
    act(() => this.onopen?.(new Event("open")));
  }

  /** Emits a frame exactly as the route writes it: `data:` is JSON text. */
  emitData(data: string): void {
    act(() => this.onmessage?.(new MessageEvent("message", { data })));
  }

  emitEvent(event: MeetingEvent): void {
    this.emitData(JSON.stringify(event));
  }

  emitError(): void {
    act(() => this.onerror?.(new Event("error")));
  }
}

const originalEventSource = globalThis.EventSource;

function transcriptEvent(
  overrides: {
    id?: number;
    name?: string | null;
    text?: string;
    start?: number;
    final?: boolean;
  } = {},
): MeetingEvent {
  const {
    id = 1,
    name = "Ada",
    text = "hello there",
    start = 0,
    final = true,
  } = overrides;

  return {
    kind: "transcript",
    botId: "bot-123",
    final,
    participant: { id, name, isHost: false },
    words: [{ text, start, end: start + 1 }],
  };
}

/** The single source that the hook under test opened. */
function currentSource(): MockEventSource {
  const source = MockEventSource.instances.at(-1);
  if (source === undefined) throw new Error("no EventSource was opened");
  return source;
}

beforeEach(() => {
  MockEventSource.instances = [];
  globalThis.EventSource = MockEventSource as unknown as typeof EventSource;
});

afterEach(() => {
  globalThis.EventSource = originalEventSource;
});

describe("useMeeting", () => {
  it("subscribes to the bot's SSE endpoint", () => {
    renderHook(() => useMeeting("bot-123"));

    expect(MockEventSource.instances).toHaveLength(1);
    expect(currentSource().url).toBe("/api/bots/bot-123/events");
  });

  it("folds streamed transcript events into meeting state", () => {
    const { result } = renderHook(() => useMeeting("bot-123"));

    currentSource().emitOpen();
    currentSource().emitEvent(transcriptEvent({ start: 0, text: "hello" }));
    currentSource().emitEvent(
      transcriptEvent({ id: 2, name: "Grace", start: 5, text: "hi" }),
    );

    expect(result.current.state.utterances).toHaveLength(2);
    expect(result.current.state.utterances.map((u) => u.text)).toEqual([
      "hello",
      "hi",
    ]);
    expect(result.current.connected).toBe(true);
  });

  it("keeps the in-flight partial separate from finalized utterances", () => {
    const { result } = renderHook(() => useMeeting("bot-123"));

    currentSource().emitOpen();
    currentSource().emitEvent(
      transcriptEvent({ final: false, text: "still speaking" }),
    );

    expect(result.current.state.utterances).toHaveLength(0);
    expect(result.current.state.partial?.text).toBe("still speaking");
  });

  it("starts disconnected and reports transport errors as disconnected", () => {
    const { result } = renderHook(() => useMeeting("bot-123"));

    expect(result.current.connected).toBe(false);

    currentSource().emitOpen();
    expect(result.current.connected).toBe(true);

    currentSource().emitError();
    expect(result.current.connected).toBe(false);
  });

  it("ignores a malformed frame instead of throwing", () => {
    const { result } = renderHook(() => useMeeting("bot-123"));

    currentSource().emitOpen();
    currentSource().emitData("not json");
    currentSource().emitEvent(transcriptEvent());

    expect(result.current.state.utterances).toHaveLength(1);
  });

  it("closes the stream on unmount", () => {
    const { unmount } = renderHook(() => useMeeting("bot-123"));
    const source = currentSource();

    unmount();

    expect(source.closed).toBe(true);
  });

  it("reopens against the new bot when botId changes", () => {
    const { rerender } = renderHook(({ botId }) => useMeeting(botId), {
      initialProps: { botId: "bot-123" },
    });
    const first = currentSource();

    rerender({ botId: "bot-456" });

    expect(first.closed).toBe(true);
    expect(MockEventSource.instances).toHaveLength(2);
    expect(currentSource().url).toBe("/api/bots/bot-456/events");
  });
});
