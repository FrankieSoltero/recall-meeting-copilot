"use client";

/**
 * Post-call panel: the recording, per-speaker stats, and the full transcript.
 *
 * This component owns ALL post-call media fetching — the page hands it only the
 * derived `state` and the bot id. Media is produced asynchronously by Recall
 * after the call ends, so "no video yet" is the normal first answer: the panel
 * polls `GET /api/bots/:botId` every 10s (capped at 30 attempts ≈ 5 minutes)
 * while `videoUrl` is null, and offers a manual refresh for the long tail beyond
 * that cap. The cap exists so a bot whose media never lands cannot leave a tab
 * polling forever.
 *
 * Replay sessions (`replay-` ids) are local fixtures with no Recall bot behind
 * them; for those the panel never touches the network and renders stats and
 * transcript straight from the in-memory state.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";

import {
  formatDuration,
  formatTimestamp,
  speakerName,
} from "../lib/meeting/format";
import type { MeetingState, Utterance } from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

/** Replay ids are assigned by the replay engine; they have no Recall bot. */
const REPLAY_ID_PREFIX = "replay-";

/** Media poll cadence and cap — ~5 minutes of automatic waiting. */
const POLL_INTERVAL_MS = 10_000;
const MAX_POLL_ATTEMPTS = 30;

export type SpeakerStat = {
  participant: Participant;
  utteranceCount: number;
  talkSeconds: number;
};

type Media = { videoUrl: string | null; transcriptUrl: string | null };

/** One rendered transcript block: everything one speaker said in a row. */
type TranscriptGroup = {
  key: string;
  speaker: string;
  /** Seconds from recording start; `null` when the source has no timing. */
  start: number | null;
  text: string;
};

const NO_MEDIA: Media = { videoUrl: null, transcriptUrl: null };

/* -------------------------------------------------------------------------- */
/* Wire schemas                                                               */
/* -------------------------------------------------------------------------- */

// Both payloads cross a trust boundary (the transcript one is Recall's own JSON,
// proxied through our route unvalidated), so they are parsed rather than cast.
// Zod objects strip unknown keys instead of rejecting them, which is exactly the
// "tolerate unknown extra fields" the download format needs.

const mediaResponseSchema = z.object({
  media: z
    .object({
      videoUrl: z.string().nullish(),
      transcriptUrl: z.string().nullish(),
    })
    .nullish(),
});

const relativeTimestampSchema = z.object({ relative: z.number() });

const transcriptDownloadSchema = z.array(
  z.object({
    participant: z
      .object({ id: z.number().nullish(), name: z.string().nullish() })
      .nullish(),
    words: z
      .array(
        z.object({
          text: z.string(),
          start_timestamp: relativeTimestampSchema.nullish(),
          end_timestamp: relativeTimestampSchema.nullish(),
        }),
      )
      .nullish(),
  }),
);

type TranscriptDownload = z.infer<typeof transcriptDownloadSchema>;

/* -------------------------------------------------------------------------- */
/* Pure helpers                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Accepts a media URL only if it is https.
 *
 * The URL is remote data that lands in `<video src>`; requiring TLS keeps a
 * compromised or malformed upstream from smuggling a `javascript:`/`data:` URL
 * into the DOM, and mirrors the same guard on the transcript proxy route.
 */
function safeMediaUrl(value: string | null | undefined): string | null {
  return typeof value === "string" && value.startsWith("https://")
    ? value
    : null;
}

/**
 * Per-speaker stats derived from the in-memory state.
 *
 * `talkTimeSeconds` (maintained by the reducer) is the source of truth for
 * duration; the summed utterance spans are only a fallback for the case where a
 * speaker has utterances but no talk-time entry, so a row can never read 0:00
 * next to a visible wall of speech.
 */
function computeSpeakerStats(state: MeetingState): SpeakerStat[] {
  const byId = new Map<number, SpeakerStat & { spannedSeconds: number }>();

  for (const utterance of state.utterances) {
    const id = utterance.participant.id;
    const span = Math.max(0, utterance.end - utterance.start);
    const existing = byId.get(id);

    if (existing === undefined) {
      byId.set(id, {
        participant: utterance.participant,
        utteranceCount: 1,
        talkSeconds: 0,
        spannedSeconds: Number.isFinite(span) ? span : 0,
      });
      continue;
    }

    existing.utteranceCount += 1;
    existing.spannedSeconds += Number.isFinite(span) ? span : 0;
  }

  const rows = [...byId.values()].map((row) => {
    const tracked = state.talkTimeSeconds[row.participant.id];
    const talkSeconds =
      typeof tracked === "number" && Number.isFinite(tracked) && tracked > 0
        ? tracked
        : row.spannedSeconds;

    return {
      participant: row.participant,
      utteranceCount: row.utteranceCount,
      talkSeconds,
    };
  });

  // Loudest first: who dominated the call is the question these stats answer.
  return rows.sort(
    (a, b) =>
      b.talkSeconds - a.talkSeconds ||
      speakerName(a.participant).localeCompare(speakerName(b.participant)),
  );
}

/**
 * Groups in-memory utterances into consecutive per-speaker blocks.
 *
 * Consecutive runs (not all-of-a-speaker's-lines) keep the transcript readable
 * as a conversation while still satisfying "grouped by speaker".
 */
function groupUtterances(utterances: Utterance[]): TranscriptGroup[] {
  const groups: TranscriptGroup[] = [];
  let currentId: number | null = null;

  for (const utterance of utterances) {
    const previous = groups[groups.length - 1];

    if (previous !== undefined && currentId === utterance.participant.id) {
      previous.text = `${previous.text} ${utterance.text}`.trim();
      continue;
    }

    currentId = utterance.participant.id;
    groups.push({
      key: utterance.id,
      speaker: speakerName(utterance.participant),
      start: utterance.start,
      text: utterance.text,
    });
  }

  return groups;
}

/** Maps a validated transcript download into render-ready speaker blocks. */
function groupDownload(download: TranscriptDownload): TranscriptGroup[] {
  return download.flatMap((entry, index) => {
    const words = entry.words ?? [];
    const text = words
      .map((word) => word.text.trim())
      .filter((word) => word !== "")
      .join(" ");

    if (text === "") return [];

    const id = entry.participant?.id;
    const name = entry.participant?.name?.trim();
    // The download's participant is looser than a `Participant` — the id itself
    // may be missing — so the shared helper is used wherever an id exists, and
    // only the genuinely unidentifiable block falls through to a generic label.
    const speaker =
      typeof id === "number"
        ? speakerName({ id, name: entry.participant?.name ?? null })
        : name !== undefined && name !== ""
          ? name
          : "Unknown speaker";

    return [
      {
        key: `download-${index}`,
        speaker,
        start: words[0]?.start_timestamp?.relative ?? null,
        text,
      },
    ];
  });
}

/* -------------------------------------------------------------------------- */
/* Component                                                                  */
/* -------------------------------------------------------------------------- */

export type PostCallPanelProps = {
  /** The derived meeting state; the panel renders once `ended` is true. */
  state: MeetingState;
  /** Recall bot id, or a `replay-` id for a local replay session. */
  botId: string;
};

export function PostCallPanel({ state, botId }: PostCallPanelProps) {
  const isReplay = botId.startsWith(REPLAY_ID_PREFIX);
  const shouldFetch = state.ended && !isReplay;

  const [media, setMedia] = useState<Media>(NO_MEDIA);
  const [downloaded, setDownloaded] = useState<TranscriptGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumping this restarts the poll cycle with a fresh attempt budget, which is
  // the whole point of the manual refresh once the cap has been hit.
  const [refreshNonce, setRefreshNonce] = useState(0);

  // "Gave up" is recorded against the poll cycle that gave up rather than as a
  // bare boolean, so a refresh (or a different bot) clears it by derivation —
  // no reset-on-mount `setState` inside the effect.
  const cycleKey = `${botId}:${refreshNonce}`;
  const [exhaustedCycle, setExhaustedCycle] = useState<string | null>(null);
  const exhausted = exhaustedCycle === cycleKey;

  // Survives effect restarts so a manual refresh does not re-download a
  // transcript that already rendered.
  const transcriptRequested = useRef(false);

  const stats = useMemo(() => computeSpeakerStats(state), [state]);
  const fromState = useMemo(
    () => groupUtterances(state.utterances),
    [state.utterances],
  );
  // The download is authoritative when it arrives; the in-memory transcript is
  // the fallback so a failed/absent download never blanks the panel.
  const transcript =
    downloaded !== null && downloaded.length > 0 ? downloaded : fromState;

  useEffect(() => {
    if (!shouldFetch) return;

    let cancelled = false;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function loadTranscript(): Promise<void> {
      if (transcriptRequested.current) return;
      transcriptRequested.current = true;

      try {
        const response = await fetch(
          `/api/bots/${encodeURIComponent(botId)}/transcript`,
        );
        if (!response.ok) throw new Error(`status ${response.status}`);

        const parsed = transcriptDownloadSchema.safeParse(
          await response.json(),
        );
        if (!parsed.success) throw new Error("unrecognized transcript payload");

        if (!cancelled) setDownloaded(groupDownload(parsed.data));
      } catch {
        // The in-memory transcript still renders, so a failed download is not
        // worth an error banner — but a later refresh may retry it.
        transcriptRequested.current = false;
      }
    }

    async function poll(): Promise<void> {
      attempts += 1;
      let next = NO_MEDIA;

      try {
        const response = await fetch(`/api/bots/${encodeURIComponent(botId)}`);
        if (!response.ok) throw new Error(`status ${response.status}`);

        const parsed = mediaResponseSchema.safeParse(await response.json());
        if (!parsed.success) throw new Error("unrecognized media payload");

        next = {
          videoUrl: safeMediaUrl(parsed.data.media?.videoUrl),
          transcriptUrl: safeMediaUrl(parsed.data.media?.transcriptUrl),
        };

        if (cancelled) return;
        setError(null);
        setMedia(next);
      } catch {
        if (cancelled) return;
        // Keep polling: a transient failure here is indistinguishable from
        // "media not ready", and both are answered by trying again.
        setError("Could not reach the media endpoint — still retrying.");
      }

      if (cancelled) return;

      if (next.transcriptUrl !== null) void loadTranscript();

      if (next.videoUrl === null && attempts < MAX_POLL_ATTEMPTS) {
        timer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
        return;
      }

      setExhaustedCycle(next.videoUrl === null ? cycleKey : null);
    }

    void poll();

    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [shouldFetch, botId, cycleKey]);

  const handleRefresh = useCallback(() => {
    setRefreshNonce((nonce) => nonce + 1);
  }, []);

  return (
    <section
      aria-label="Post-call"
      className="flex h-full min-h-0 flex-col overflow-y-auto rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Post-call
        </h2>
        {shouldFetch ? (
          <button
            type="button"
            onClick={handleRefresh}
            className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Refresh media
          </button>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 px-4 py-3">
        {/* Recording */}
        {isReplay ? (
          <p
            data-testid="replay-note"
            className="rounded-md border border-zinc-200 px-3 py-2 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-300"
          >
            This is a replay session — no media. Stats and transcript below come
            from the replayed events.
          </p>
        ) : media.videoUrl !== null ? (
          <video
            data-testid="recording-video"
            controls
            preload="metadata"
            src={media.videoUrl}
            className="w-full rounded-md bg-black"
          />
        ) : (
          <div
            data-testid="media-processing"
            className="rounded-md border border-zinc-200 px-3 py-2 text-sm text-zinc-600 dark:border-zinc-800 dark:text-zinc-300"
          >
            <p>Recording is still processing&hellip;</p>
            {exhausted ? (
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Stopped checking automatically after {MAX_POLL_ATTEMPTS}{" "}
                attempts. Use &ldquo;Refresh media&rdquo; to check again.
              </p>
            ) : null}
            {error === null ? null : (
              <p className="mt-1 text-xs text-red-700 dark:text-red-300">
                {error}
              </p>
            )}
          </div>
        )}

        {/* Per-speaker stats */}
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase dark:text-zinc-400">
            Speaker stats
          </h3>
          {stats.length === 0 ? (
            <p
              data-testid="stats-empty"
              className="text-sm text-zinc-500 dark:text-zinc-400"
            >
              Nobody spoke in this session.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {stats.map((stat) => (
                <li
                  key={stat.participant.id}
                  data-testid="speaker-stat"
                  data-participant-id={stat.participant.id}
                  data-utterance-count={stat.utteranceCount}
                  data-talk-seconds={stat.talkSeconds}
                  className="flex items-baseline justify-between gap-2 text-sm"
                >
                  <span className="truncate font-medium text-zinc-800 dark:text-zinc-100">
                    {speakerName(stat.participant)}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    {stat.utteranceCount}{" "}
                    {stat.utteranceCount === 1 ? "utterance" : "utterances"}{" "}
                    &middot; {formatDuration(stat.talkSeconds)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Full transcript */}
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-zinc-500 uppercase dark:text-zinc-400">
            Full transcript
          </h3>
          {transcript.length === 0 ? (
            <p
              data-testid="transcript-empty"
              className="text-sm text-zinc-500 dark:text-zinc-400"
            >
              No transcript for this session.
            </p>
          ) : (
            <ol className="flex flex-col gap-2">
              {transcript.map((group) => (
                <li
                  key={group.key}
                  data-testid="transcript-group"
                  data-speaker={group.speaker}
                >
                  <div className="flex items-baseline gap-2 text-xs">
                    <span className="font-medium text-zinc-700 dark:text-zinc-200">
                      {group.speaker}
                    </span>
                    {group.start === null ? null : (
                      <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                        {/* A transcript timecode is a MOMENT, so it floors —
                            the same block must read identically here and in the
                            live panes. The speaker stats above are measured
                            QUANTITIES and use `formatDuration`, which rounds.
                            One local helper used to serve both, and rounding a
                            moment is the bug that produced. */}
                        {formatTimestamp(group.start)}
                      </span>
                    )}
                  </div>
                  <p className="text-sm break-words text-zinc-800 dark:text-zinc-200">
                    {group.text}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}
