import path from "node:path";

import { z } from "zod";

import { requireBearer } from "../../../lib/auth";
import { getEnv } from "../../../lib/env";
import { startReplay } from "../../../lib/replay/engine";

/**
 * `POST /api/replay` — start a replay of a recorded session.
 *
 * Operator-facing and therefore bearer-gated with `APP_API_TOKEN`: a replay
 * writes into the live event store and creates a session log, so an anonymous
 * caller must not be able to trigger one.
 *
 * The optional `sessionPath` is untrusted input that ends up at `readFile`, so
 * it is confined to the two directories that legitimately hold sessions
 * (`fixtures/`, `sessions/`). Validation is deny-by-default and is done twice
 * over — lexically on the supplied string and again on the resolved absolute
 * path — so neither traversal (`../`), absolute paths, nor an odd but
 * fixtures-prefixed string can reach the filesystem outside those roots.
 */

/** Node APIs (fs, path, crypto) are used down-stack; never the edge runtime. */
export const runtime = "nodejs";

/** Directories a replayable session may live in, relative to the project root. */
const ALLOWED_SESSION_ROOTS = ["fixtures", "sessions"] as const;

const bodySchema = z
  .object({ sessionPath: z.string().optional() })
  .loose();

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * True iff `candidate` is a relative path contained in one of the allowed roots.
 *
 * Rejects empty strings, NUL bytes, absolute paths, and anything that escapes
 * (or merely leaves) an allowed root once normalized.
 */
function isAllowedSessionPath(candidate: string): boolean {
  if (candidate.length === 0 || candidate.includes("\0")) return false;
  // Backslashes are path separators on Windows; treat them as suspicious
  // everywhere rather than letting platform differences decide.
  if (candidate.includes("\\")) return false;
  if (path.isAbsolute(candidate)) return false;

  const normalized = path.normalize(candidate);
  if (normalized.split(path.sep).includes("..")) return false;

  const projectRoot = process.cwd();
  const resolved = path.resolve(projectRoot, normalized);

  return ALLOWED_SESSION_ROOTS.some((root) => {
    const rootPath = path.resolve(projectRoot, root);
    // The trailing separator prevents `sessions-secret/` matching `sessions`.
    return resolved.startsWith(`${rootPath}${path.sep}`);
  });
}

/** Parsed body, or `null` when the request carries no body at all. */
async function readBody(req: Request): Promise<unknown | null> {
  const raw = await req.text();
  if (raw.trim().length === 0) return null;
  return JSON.parse(raw) as unknown;
}

export async function POST(req: Request): Promise<Response> {
  if (!requireBearer(req, getEnv().appApiToken)) {
    return json({ error: "unauthorized" }, 401);
  }

  let body: unknown | null;
  try {
    body = await readBody(req);
  } catch {
    return json({ error: "invalid_body" }, 400);
  }

  let sessionPath: string | undefined;
  if (body !== null) {
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return json({ error: "invalid_body" }, 400);
    }
    sessionPath = parsed.data.sessionPath;
  }

  if (sessionPath !== undefined && !isAllowedSessionPath(sessionPath)) {
    // The rejected value is echoed nowhere: it is attacker-controlled.
    return json({ error: "invalid_session_path" }, 400);
  }

  let result: Awaited<ReturnType<typeof startReplay>>;
  try {
    result = await startReplay(sessionPath);
  } catch (cause) {
    console.error("[replay] failed to start replay", cause);
    return json({ error: "replay_failed" }, 500);
  }

  if ("error" in result) {
    return json({ botId: result.botId }, 409);
  }

  return json({ botId: result.botId }, 201);
}
