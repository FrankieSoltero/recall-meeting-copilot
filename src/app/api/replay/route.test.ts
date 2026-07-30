import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The engine is exercised by its own suite; these tests are about the HTTP
// contract, so the engine is stubbed and its results are mapped to responses.
vi.mock("../../../lib/replay/engine", () => ({
  startReplay: vi.fn(),
}));

import { __resetEnvForTests } from "../../../lib/env";
import { startReplay } from "../../../lib/replay/engine";
import { POST } from "./route";

const APP_API_TOKEN = "test-app-token";

/** A complete, valid set of server env vars. Values are test-only fakes. */
const VALID_ENV: Record<string, string> = {
  RECALL_API_KEY: "test-recall-api-key",
  RECALL_WEBHOOK_SECRET: "test-webhook-secret",
  PUBLIC_WEBHOOK_URL: "https://example.test/api/webhooks/recall",
  REALTIME_WEBHOOK_TOKEN: "test-realtime-token",
  APP_API_TOKEN,
};

const MANAGED_KEYS = [...Object.keys(VALID_ENV), "RECALL_REGION"];

let snapshot: Record<string, string | undefined>;

function post(options: { token?: string; body?: unknown } = {}): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (options.token !== undefined) {
    headers.set("authorization", `Bearer ${options.token}`);
  }
  return new Request("http://localhost/api/replay", {
    method: "POST",
    headers,
    body: options.body === undefined ? null : JSON.stringify(options.body),
  });
}

beforeEach(() => {
  snapshot = {};
  for (const key of MANAGED_KEYS) {
    snapshot[key] = process.env[key];
    delete process.env[key];
  }
  Object.assign(process.env, VALID_ENV);
  __resetEnvForTests();
  vi.mocked(startReplay).mockReset();
  vi.mocked(startReplay).mockResolvedValue({ botId: "replay-1" });
});

afterEach(() => {
  for (const key of MANAGED_KEYS) {
    const previous = snapshot[key];
    if (previous === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previous;
    }
  }
  __resetEnvForTests();
  vi.restoreAllMocks();
});

describe("POST /api/replay", () => {
  it("rejects a request without a bearer token", async () => {
    // Behavior row: "no auth".
    const response = await POST(post());

    expect(response.status).toBe(401);
    expect(startReplay).not.toHaveBeenCalled();
  });

  it("rejects a request with the wrong bearer token", async () => {
    const response = await POST(post({ token: "not-the-token" }));

    expect(response.status).toBe(401);
    expect(startReplay).not.toHaveBeenCalled();
  });

  it("starts a replay and returns 201 with the bot id", async () => {
    // Behavior row: "route ok".
    const response = await POST(post({ token: APP_API_TOKEN }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ botId: "replay-1" });
    expect(startReplay).toHaveBeenCalledWith(undefined);
  });

  it("forwards an allowed session path to the engine", async () => {
    const response = await POST(
      post({ token: APP_API_TOKEN, body: { sessionPath: "sessions/replay-1.jsonl" } }),
    );

    expect(response.status).toBe(201);
    expect(startReplay).toHaveBeenCalledWith("sessions/replay-1.jsonl");
  });

  it("returns 409 with the in-flight bot id when a replay is running", async () => {
    // Behavior row: "conflict".
    vi.mocked(startReplay).mockResolvedValue({
      error: "already_running",
      botId: "replay-7",
    });

    const response = await POST(post({ token: APP_API_TOKEN }));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ botId: "replay-7" });
  });

  it("rejects a traversing session path", async () => {
    // Behavior row: "traversal".
    const response = await POST(
      post({ token: APP_API_TOKEN, body: { sessionPath: "../secret" } }),
    );

    expect(response.status).toBe(400);
    expect(startReplay).not.toHaveBeenCalled();
  });

  it.each([
    "fixtures/../../etc/passwd",
    "/etc/passwd",
    "sessions/../../etc/passwd",
    "secrets/demo.jsonl",
    "",
  ])("rejects the out-of-bounds session path %j", async (sessionPath) => {
    const response = await POST(post({ token: APP_API_TOKEN, body: { sessionPath } }));

    expect(response.status).toBe(400);
    expect(startReplay).not.toHaveBeenCalled();
  });

  it("rejects a non-string session path", async () => {
    const response = await POST(post({ token: APP_API_TOKEN, body: { sessionPath: 42 } }));

    expect(response.status).toBe(400);
    expect(startReplay).not.toHaveBeenCalled();
  });
});
