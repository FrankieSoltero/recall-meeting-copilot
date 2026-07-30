/**
 * `GET /api/bots/:botId` — the post-call snapshot for one bot: the reduced
 * `MeetingState` plus the media download URLs, if Recall has produced them.
 *
 * DELIBERATELY UNAUTHENTICATED (see Global Constraints / README limitations):
 * the browser's `EventSource` cannot send an `Authorization` header, so the
 * per-bot read surface is gated only by the unguessability of the bot id. Bot
 * ids do ride in access-log-visible URLs and this response carries real
 * transcript PII — that exposure is named, accepted, and documented; do not
 * "fix" it here by adding a token the SSE client cannot send.
 *
 * Media is fetched lazily and defensively: Recall is only asked for it once the
 * meeting has ended (before that the shortcuts are always empty), never for a
 * replay session (which has no Recall bot behind it at all), and a Recall
 * failure degrades to null media rather than failing the whole snapshot — the
 * state is the valuable part of this response and must survive an upstream
 * outage.
 */

import { getState } from "../../../../lib/meeting/store";
import { getBot, RecallApiError } from "../../../../lib/recall/client";

/**
 * Replay sessions are assigned `replay-<n>` ids by the replay engine. They are
 * local fixtures, so no Recall bot exists to ask about — calling `getBot` would
 * be a guaranteed 404 against a live API.
 */
const REPLAY_ID_PREFIX = "replay-";

/** The response's media block when no download URLs are available. */
const NO_MEDIA = { videoUrl: null, transcriptUrl: null } as const;

/** Reading in-memory session state must never be served from a cache. */
export const dynamic = "force-dynamic";

/**
 * `dynamic` governs Next's own render cache; this header governs everyone
 * downstream. The body carries live transcript PII over an unauthenticated
 * surface, so no browser, proxy or CDN may retain it. Matches the SSE route.
 */
const NO_STORE = { "Cache-Control": "no-store" } as const;

type Media = { videoUrl: string | null; transcriptUrl: string | null };

/**
 * Resolves the media block for a bot, returning `NO_MEDIA` for every case in
 * which Recall either cannot or should not be asked.
 */
async function resolveMedia(botId: string, ended: boolean): Promise<Media> {
  if (botId.startsWith(REPLAY_ID_PREFIX) || !ended) {
    return NO_MEDIA;
  }

  try {
    const bot = await getBot(botId);
    return { videoUrl: bot.videoUrl, transcriptUrl: bot.transcriptUrl };
  } catch (cause) {
    // Every failure mode is absorbed, not just RecallApiError: an unhandled
    // rejection here would turn a recoverable media lookup into a 500 that
    // hides the meeting state the client actually came for.
    const detail =
      cause instanceof RecallApiError ? `status ${cause.status}` : String(cause);
    console.warn(
      `[api/bots/:botId] media lookup failed for bot ${botId} (${detail}); serving null media`,
    );
    return NO_MEDIA;
  }
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ botId: string }> },
): Promise<Response> {
  // Next 16 delivers dynamic route params as a Promise.
  const { botId } = await ctx.params;

  const state = getState(botId);
  if (state === null) {
    return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }

  const media = await resolveMedia(botId, state.ended);

  return Response.json({ state, media }, { headers: NO_STORE });
}
