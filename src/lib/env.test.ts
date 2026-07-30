import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { __resetEnvForTests, getEnv } from "./env";

/**
 * A complete, valid set of server env vars. Values are test-only fakes.
 * `RECALL_REGION` is deliberately omitted so the default can be asserted.
 */
const VALID_ENV: Record<string, string> = {
  RECALL_API_KEY: "test-recall-api-key",
  RECALL_WEBHOOK_SECRET: "test-webhook-secret",
  PUBLIC_WEBHOOK_URL: "https://example.test/api/webhooks/recall",
  REALTIME_WEBHOOK_TOKEN: "test-realtime-token",
  APP_API_TOKEN: "test-app-token",
};

const MANAGED_KEYS = [...Object.keys(VALID_ENV), "RECALL_REGION"];

let snapshot: Record<string, string | undefined>;

beforeEach(() => {
  snapshot = {};
  for (const key of MANAGED_KEYS) {
    snapshot[key] = process.env[key];
    delete process.env[key];
  }
  Object.assign(process.env, VALID_ENV);
  __resetEnvForTests();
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
});

describe("getEnv", () => {
  it("returns a typed object and defaults RECALL_REGION to us-west-2", () => {
    // Behavior row: "all vars set".
    const env = getEnv();

    expect(env).toEqual({
      recallApiKey: "test-recall-api-key",
      recallRegion: "us-west-2",
      recallWebhookSecret: "test-webhook-secret",
      publicWebhookUrl: "https://example.test/api/webhooks/recall",
      realtimeWebhookToken: "test-realtime-token",
      appApiToken: "test-app-token",
    });
  });

  it("honours an explicit RECALL_REGION over the default", () => {
    process.env.RECALL_REGION = "eu-central-1";
    __resetEnvForTests();

    expect(getEnv().recallRegion).toBe("eu-central-1");
  });

  it("throws naming RECALL_API_KEY when it is missing", () => {
    // Behavior row: "missing var".
    delete process.env.RECALL_API_KEY;
    __resetEnvForTests();

    expect(() => getEnv()).toThrow(/RECALL_API_KEY/);
  });

  it("throws naming a var that is present but empty", () => {
    process.env.APP_API_TOKEN = "";
    __resetEnvForTests();

    expect(() => getEnv()).toThrow(/APP_API_TOKEN/);
  });

  it("names every missing var in a single error message", () => {
    delete process.env.RECALL_WEBHOOK_SECRET;
    delete process.env.PUBLIC_WEBHOOK_URL;
    __resetEnvForTests();

    let message = "";
    try {
      getEnv();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain("RECALL_WEBHOOK_SECRET");
    expect(message).toContain("PUBLIC_WEBHOOK_URL");
  });

  it("never leaks secret values in the error message", () => {
    delete process.env.RECALL_API_KEY;
    __resetEnvForTests();

    let message = "";
    try {
      getEnv();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).not.toContain("test-webhook-secret");
    expect(message).not.toContain("test-app-token");
  });

  it("rejects a PUBLIC_WEBHOOK_URL that is not a URL", () => {
    process.env.PUBLIC_WEBHOOK_URL = "not-a-url";
    __resetEnvForTests();

    expect(() => getEnv()).toThrow(/PUBLIC_WEBHOOK_URL/);
  });

  it("memoizes after the first successful parse", () => {
    const first = getEnv();
    process.env.RECALL_API_KEY = "changed-after-memoization";
    const second = getEnv();

    expect(second).toBe(first);
    expect(second.recallApiKey).toBe("test-recall-api-key");
  });

  it("does not memoize a failed parse", () => {
    delete process.env.RECALL_API_KEY;
    __resetEnvForTests();
    expect(() => getEnv()).toThrow(/RECALL_API_KEY/);

    process.env.RECALL_API_KEY = "recovered-key";
    expect(getEnv().recallApiKey).toBe("recovered-key");
  });
});
