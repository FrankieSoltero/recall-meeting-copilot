import { describe, expect, it } from "vitest";

import { requireBearer, requireQueryToken } from "./auth";

const EXPECTED = "abc";

function reqWithAuth(value?: string): Request {
  const headers = new Headers();
  if (value !== undefined) {
    headers.set("Authorization", value);
  }
  return new Request("https://example.test/api/thing", { headers });
}

describe("requireBearer", () => {
  it("returns true for a matching Bearer token", () => {
    // Behavior row: "bearer ok".
    expect(requireBearer(reqWithAuth("Bearer abc"), EXPECTED)).toBe(true);
  });

  it("accepts a case-insensitive scheme", () => {
    expect(requireBearer(reqWithAuth("bearer abc"), EXPECTED)).toBe(true);
  });

  it("returns false for a wrong token of the same length", () => {
    // Behavior row: "bearer bad" (wrong).
    expect(requireBearer(reqWithAuth("Bearer xyz"), EXPECTED)).toBe(false);
  });

  it("returns false when the Authorization header is absent", () => {
    // Behavior row: "bearer bad" (absent).
    expect(requireBearer(reqWithAuth(), EXPECTED)).toBe(false);
  });

  it("returns false without throwing on a length mismatch", () => {
    // Behavior row: "bearer bad" (length mismatch) — timingSafeEqual throws on
    // unequal buffer lengths, so the helper must never hand it raw tokens.
    expect(() => requireBearer(reqWithAuth("Bearer abcdefgh"), EXPECTED)).not.toThrow();
    expect(requireBearer(reqWithAuth("Bearer abcdefgh"), EXPECTED)).toBe(false);
    expect(requireBearer(reqWithAuth("Bearer a"), EXPECTED)).toBe(false);
  });

  it("returns false for a non-Bearer scheme carrying the right token", () => {
    expect(requireBearer(reqWithAuth("Basic abc"), EXPECTED)).toBe(false);
    expect(requireBearer(reqWithAuth("abc"), EXPECTED)).toBe(false);
  });

  it("returns false when the token or the expected value is empty", () => {
    expect(requireBearer(reqWithAuth("Bearer "), EXPECTED)).toBe(false);
    expect(requireBearer(reqWithAuth("Bearer abc"), "")).toBe(false);
    expect(requireBearer(reqWithAuth("Bearer "), "")).toBe(false);
  });
});

describe("requireQueryToken", () => {
  it("returns true for a matching token query param", () => {
    // Behavior row: "query ok".
    expect(requireQueryToken("https://example.test/api/rt?token=abc", EXPECTED)).toBe(true);
    expect(requireQueryToken(new URL("https://example.test/api/rt?token=abc"), EXPECTED)).toBe(true);
  });

  it("returns false for a wrong token", () => {
    // Behavior row: "query bad".
    expect(requireQueryToken("https://example.test/api/rt?token=xyz", EXPECTED)).toBe(false);
  });

  it("returns false when the token param is absent", () => {
    expect(requireQueryToken("https://example.test/api/rt", EXPECTED)).toBe(false);
    expect(requireQueryToken("https://example.test/api/rt?other=abc", EXPECTED)).toBe(false);
  });

  it("returns false without throwing on a length mismatch", () => {
    expect(() =>
      requireQueryToken("https://example.test/api/rt?token=abcdefgh", EXPECTED),
    ).not.toThrow();
    expect(requireQueryToken("https://example.test/api/rt?token=abcdefgh", EXPECTED)).toBe(false);
  });

  it("returns false when the token or the expected value is empty", () => {
    expect(requireQueryToken("https://example.test/api/rt?token=", EXPECTED)).toBe(false);
    expect(requireQueryToken("https://example.test/api/rt?token=abc", "")).toBe(false);
  });

  it("returns false without throwing on an unparseable url", () => {
    expect(() => requireQueryToken("::not a url::", EXPECTED)).not.toThrow();
    expect(requireQueryToken("::not a url::", EXPECTED)).toBe(false);
  });
});
