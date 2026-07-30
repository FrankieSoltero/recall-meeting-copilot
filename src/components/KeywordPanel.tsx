"use client";

/**
 * Keyword flags panel: the editable keyword list plus every utterance that
 * matched one of them.
 *
 * The list itself is CONTROLLED by the page — the same array also feeds
 * `TranscriptPane`, so a single owner upstream keeps the panel's hits and the
 * transcript's highlights from ever disagreeing. Only the in-progress text of
 * the add field is local state.
 *
 * Hits are recomputed on render rather than cached in the reducer, for the same
 * reason as in `TranscriptPane`: the keyword list is user-editable, and
 * recomputing keeps flags in sync without re-folding the event log.
 */

import { useMemo, useState } from "react";

import { matchKeywords } from "../lib/insights/keywords";
import type { Utterance } from "../lib/meeting/types";
import type { Participant } from "../lib/recall/events";

export type KeywordPanelProps = {
  /** Finalized utterances, oldest first. */
  utterances: Utterance[];
  /** Literal keywords to flag; matching is case-insensitive. */
  keywords: string[];
  /** Called with the complete next list whenever the user edits it. */
  onKeywordsChange: (next: string[]) => void;
};

/** One matched (keyword, utterance) pair — the unit a hit row renders. */
type KeywordHit = {
  keyword: string;
  utterance: Utterance;
};

/** Display name for a participant; platforms omit the name surprisingly often. */
function speakerName(participant: Participant): string {
  const name = participant.name?.trim();
  return name !== undefined && name !== "" ? name : `Speaker ${participant.id}`;
}

/**
 * Flattens utterances into one row per matched keyword.
 *
 * An utterance mentioning two flagged keywords is deliberately listed twice —
 * the panel is read as "what was said about X", so each keyword owns its own
 * row rather than being collapsed into a multi-tag row.
 */
function collectHits(utterances: Utterance[], keywords: string[]): KeywordHit[] {
  return utterances.flatMap((utterance) =>
    matchKeywords(utterance.text, keywords).map((keyword) => ({
      keyword,
      utterance,
    })),
  );
}

export function KeywordPanel({
  utterances,
  keywords,
  onKeywordsChange,
}: KeywordPanelProps) {
  const [draft, setDraft] = useState("");

  const hits = useMemo(
    () => collectHits(utterances, keywords),
    [utterances, keywords],
  );

  function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    // The panel edits client state only; a native submit would reload the page
    // and drop the live `EventSource` subscription with it.
    event.preventDefault();

    const trimmed = draft.trim();
    if (trimmed === "") return;

    // Matching is case-insensitive, so a case variant would be a silent no-op
    // tag that flags nothing new. Swallow it rather than growing the list.
    const isDuplicate = keywords.some(
      (keyword) => keyword.trim().toLowerCase() === trimmed.toLowerCase(),
    );

    setDraft("");
    if (isDuplicate) return;

    onKeywordsChange([...keywords, trimmed]);
  }

  /** Removal is by index: it stays correct even if the list holds duplicates. */
  function handleRemove(index: number) {
    onKeywordsChange(keywords.filter((_, position) => position !== index));
  }

  return (
    <section
      aria-label="Keyword flags"
      className="rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
    >
      <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900 dark:border-zinc-800 dark:text-zinc-100">
        Keyword flags
      </h2>

      <div className="flex flex-col gap-3 px-4 py-3">
        <ul className="flex flex-wrap gap-1.5">
          {keywords.map((keyword, index) => (
            <li
              key={`${keyword}-${index}`}
              className="flex items-center gap-1 rounded-full bg-amber-50 py-0.5 pr-1 pl-2.5 text-xs text-amber-900 ring-1 ring-amber-300 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-700"
            >
              <span>{keyword}</span>
              <button
                type="button"
                data-testid={`keyword-remove-${keyword}`}
                aria-label={`Remove keyword ${keyword}`}
                onClick={() => handleRemove(index)}
                className="flex h-4 w-4 items-center justify-center rounded-full leading-none text-amber-700 transition-colors hover:bg-amber-200 hover:text-amber-950 dark:text-amber-300 dark:hover:bg-amber-800 dark:hover:text-amber-50"
              >
                <span aria-hidden="true">&times;</span>
              </button>
            </li>
          ))}
        </ul>

        <form onSubmit={handleAdd} className="flex gap-2">
          <label htmlFor="keyword-input" className="sr-only">
            Add keyword
          </label>
          <input
            id="keyword-input"
            data-testid="keyword-input"
            type="text"
            value={draft}
            autoComplete="off"
            placeholder="Add a keyword&hellip;"
            onChange={(event) => setDraft(event.target.value)}
            className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-transparent px-2 py-1 text-xs text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-zinc-500 dark:border-zinc-700 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-400"
          />
          <button
            type="submit"
            className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Add
          </button>
        </form>

        {hits.length === 0 ? (
          <p
            data-testid="keyword-empty"
            className="py-3 text-center text-sm text-zinc-500 dark:text-zinc-400"
          >
            No keyword hits yet&hellip;
          </p>
        ) : (
          <ol className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {hits.map((hit) => (
              <li
                key={`${hit.utterance.id}-${hit.keyword}`}
                data-testid="keyword-hit"
              >
                <div className="flex items-baseline gap-2 text-xs">
                  <span className="rounded-sm bg-amber-100 px-1.5 font-medium text-amber-900 dark:bg-amber-900/60 dark:text-amber-100">
                    {hit.keyword}
                  </span>
                  <span className="font-medium text-zinc-700 dark:text-zinc-200">
                    {speakerName(hit.utterance.participant)}
                  </span>
                </div>
                <p className="text-sm break-words text-zinc-800 dark:text-zinc-200">
                  {hit.utterance.text}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
