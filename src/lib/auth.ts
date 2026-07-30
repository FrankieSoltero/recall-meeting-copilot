import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Shared, server-only auth helpers for route handlers.
 *
 * Both helpers compare secrets in constant time. `crypto.timingSafeEqual`
 * throws when the two buffers differ in length, so tokens are first reduced to
 * fixed-width SHA-256 digests: the comparison is then always well-defined, never
 * throws on a length mismatch, and does not leak the secret's length via timing.
 */

const EMPTY_DIGEST_GUARD = "";

/** Constant-time equality for two secret strings. Never throws. */
function secretEquals(actual: string, expected: string): boolean {
  // An empty secret must never authenticate anything — a misconfigured server
  // with an unset token would otherwise accept an empty client token.
  if (actual === EMPTY_DIGEST_GUARD || expected === EMPTY_DIGEST_GUARD) {
    return false;
  }

  const actualDigest = createHash("sha256").update(actual, "utf8").digest();
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();

  return timingSafeEqual(actualDigest, expectedDigest);
}

/**
 * Returns true iff `req` carries an `Authorization: Bearer <token>` header whose
 * token matches `expected`. Wrong, absent, malformed, or differently-sized
 * tokens all return false without throwing.
 */
export function requireBearer(req: Request, expected: string): boolean {
  const header = req.headers.get("authorization");
  if (header === null) {
    return false;
  }

  const match = /^Bearer[ ]+(.*)$/i.exec(header.trim());
  if (match === null) {
    return false;
  }

  return secretEquals(match[1].trim(), expected);
}

/**
 * Returns true iff `url` carries a `token` query parameter matching `expected`.
 * Absent, wrong, differently-sized tokens and unparseable URLs all return false
 * without throwing.
 */
export function requireQueryToken(url: string | URL, expected: string): boolean {
  let parsed: URL;
  try {
    // Relative paths are tolerated: only the query string matters here.
    parsed = url instanceof URL ? url : new URL(url, "http://localhost");
  } catch {
    return false;
  }

  const token = parsed.searchParams.get("token");
  if (token === null) {
    return false;
  }

  return secretEquals(token, expected);
}
