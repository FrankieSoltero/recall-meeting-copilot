import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/recall/client", () => ({ createBot: vi.fn() }));
vi.mock("../lib/replay/engine", () => ({ startReplay: vi.fn() }));

import { createBot } from "../lib/recall/client";
import { startReplay } from "../lib/replay/engine";
import { createBotAction, startReplayAction, type BotFormState } from "./actions";

const createBotMock = vi.mocked(createBot);
const startReplayMock = vi.mocked(startReplay);

const IDLE: BotFormState = { error: null };

function form(meetingUrl: string | null): FormData {
  const data = new FormData();
  if (meetingUrl !== null) data.set("meetingUrl", meetingUrl);
  return data;
}

/**
 * `redirect()` signals by throwing a Next-internal error whose `digest` carries
 * the destination, so a redirecting action is asserted on the throw — returning
 * normally would mean no redirect happened.
 */
async function expectRedirect(
  run: () => Promise<unknown>,
  path: string,
): Promise<void> {
  let thrown: unknown;
  try {
    await run();
  } catch (cause) {
    thrown = cause;
  }

  expect((thrown as Error | undefined)?.message).toBe("NEXT_REDIRECT");
  expect((thrown as { digest?: string }).digest).toContain(`;${path};`);
}

describe("createBotAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects a malformed meeting URL without calling Recall", async () => {
    const state = await createBotAction(IDLE, form("not-a-url"));

    expect(state.error).toBeTruthy();
    expect(createBotMock).not.toHaveBeenCalled();
  });

  it("rejects a non-http(s) URL without calling Recall", async () => {
    const state = await createBotAction(IDLE, form("javascript:alert(1)"));

    expect(state.error).toBeTruthy();
    expect(createBotMock).not.toHaveBeenCalled();
  });

  it("rejects a missing meeting URL without calling Recall", async () => {
    const state = await createBotAction(IDLE, form(null));

    expect(state.error).toBeTruthy();
    expect(createBotMock).not.toHaveBeenCalled();
  });

  it("creates the bot and redirects to its page for a valid meeting URL", async () => {
    createBotMock.mockResolvedValue({ id: "bot-123" });

    await expectRedirect(
      () => createBotAction(IDLE, form("  https://meet.google.com/abc-defg-hij  ")),
      "/bots/bot-123",
    );

    expect(createBotMock).toHaveBeenCalledTimes(1);
    expect(createBotMock).toHaveBeenCalledWith("https://meet.google.com/abc-defg-hij");
  });

  it("reports an error instead of redirecting when Recall rejects the call", async () => {
    createBotMock.mockRejectedValue(new Error("recall exploded"));

    const state = await createBotAction(IDLE, form("https://meet.google.com/abc-defg-hij"));

    expect(state.error).toBeTruthy();
    // Upstream failure text is operator-facing only; it must not leak to the UI.
    expect(state.error).not.toContain("recall exploded");
  });
});

describe("startReplayAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to the in-flight replay when one is already running", async () => {
    startReplayMock.mockResolvedValue({ error: "already_running", botId: "replay-1" });

    await expectRedirect(() => startReplayAction(), "/bots/replay-1");
  });

  it("redirects to the newly started replay", async () => {
    startReplayMock.mockResolvedValue({ botId: "replay-2" });

    await expectRedirect(() => startReplayAction(), "/bots/replay-2");

    expect(startReplayMock).toHaveBeenCalledTimes(1);
  });
});
