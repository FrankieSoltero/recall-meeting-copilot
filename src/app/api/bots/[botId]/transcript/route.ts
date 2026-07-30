/**
 * `GET /api/bots/:botId/transcript` — server-side proxy for the post-call
 * transcript download.
 *
 * The proxy exists so the Recall API key never reaches the browser: the client
 * knows only the bot id, and this handler resolves the (short-lived, pre-signed)
 * download URL and streams back its JSON.
 *
 * DELIBERATELY UNAUTHENTICATED, for the same `EventSource` reason as the parent
 * route — see `../route.ts` and the README limitations.
 *
 * Every failure — unknown bot, replay session, Recall error, transcript not yet
 * produced, unreadable download — collapses to a single 404. The client's only
 * meaningful question is "can I render a transcript?", and distinguishing the
 * causes to an unauthenticated caller would leak upstream detail for no gain.
 */

import { getState } from "../../../../../lib/meeting/store";
import { getBot } from "../../../../../lib/recall/client";

/** Replay sessions are local fixtures with no Recall bot behind them. */
const REPLAY_ID_PREFIX = "replay-";

/** Transcript downloads are per-request pre-signed URLs; never cache them. */
export const dynamic = "force-dynamic";

/**
 * `dynamic` governs Next's own render cache; this header governs everyone
 * downstream. The body is a full meeting transcript served over an
 * unauthenticated surface, so no browser, proxy or CDN may retain it. Matches
 * the SSE route.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;

function notFound(): Response {
  return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
}

/**
 * The transcript download URL for a bot, or `null` if there is not one to fetch.
 * Recall failures are logged and reported as "no URL" rather than thrown.
 */
async function transcriptUrlFor(botId: string): Promise<string | null> {
  try {
    return (await getBot(botId)).transcriptUrl;
  } catch (cause) {
    console.warn(
      `[api/bots/:botId/transcript] getBot failed for bot ${botId}`,
      cause,
    );
    return null;
  }
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ botId: string }> },
): Promise<Response> {
  // Next 16 delivers dynamic route params as a Promise.
  const { botId } = await ctx.params;

  if (getState(botId) === null || botId.startsWith(REPLAY_ID_PREFIX)) {
    return notFound();
  }

  const url = await transcriptUrlFor(botId);
  if (url === null || url.length === 0) {
    return notFound();
  }

  // The URL originates from Recall, not from the caller, but it is still an
  // outbound request built from remote data — require TLS before following it.
  if (!url.startsWith("https://")) {
    console.warn(
      `[api/bots/:botId/transcript] refusing non-https transcript URL for bot ${botId}`,
    );
    return notFound();
  }

  try {
    const download = await fetch(url);
    if (!download.ok) {
      console.warn(
        `[api/bots/:botId/transcript] download for bot ${botId} returned ${download.status}`,
      );
      return notFound();
    }

    const payload = (await download.json()) as unknown;
    return Response.json(payload, { headers: NO_STORE });
  } catch (cause) {
    console.warn(
      `[api/bots/:botId/transcript] download failed for bot ${botId}`,
      cause,
    );
    return notFound();
  }
}
