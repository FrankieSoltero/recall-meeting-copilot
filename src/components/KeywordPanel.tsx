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
import { speakerName } from "../lib/meeting/format";
import type { Utterance } from "../lib/meeting/types";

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
      className="rounded-[7px] border border-edge bg-panel"
    >
      <h2 className="border-b border-edge px-4 py-2.5 font-mono text-[10px] tracking-[0.14em] text-ink-2 uppercase">
        Keyword flags
      </h2>

      <div className="flex flex-col gap-3 px-4 py-3">
        <ul className="flex flex-wrap gap-1.5">
          {keywords.map((keyword, index) => (
            <li
              key={`${keyword}-${index}`}
              // Flag-coloured because a keyword tag IS the flag, stated once:
              // the same token marks the hits below and in the timeline.
              style={{
                color: "var(--color-flag)",
                borderColor:
                  "color-mix(in oklab, var(--color-flag) 40%, transparent)",
                backgroundColor:
                  "color-mix(in oklab, var(--color-flag) 8%, transparent)",
              }}
              className="flex items-center gap-1 rounded-[4px] border py-0.5 pr-1 pl-2 font-mono text-[11px]"
            >
              <span>{keyword}</span>
              <button
                type="button"
                data-testid={`keyword-remove-${keyword}`}
                aria-label={`Remove keyword ${keyword}`}
                onClick={() => handleRemove(index)}
                className="flex h-4 w-4 items-center justify-center rounded-[3px] leading-none opacity-70 transition-opacity hover:opacity-100"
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
            className="min-w-0 flex-1 rounded-[5px] border border-edge bg-transparent px-2 py-1 font-mono text-[11px] text-ink outline-none placeholder:text-ink-2/70 focus:border-ink-2"
          />
          <button
            type="submit"
            className="shrink-0 rounded-[5px] border border-edge px-2.5 py-1 text-xs font-medium text-ink transition-colors hover:border-ink-2"
          >
            Add
          </button>
        </form>

        {hits.length === 0 ? (
          <p
            data-testid="keyword-empty"
            className="py-3 text-center text-sm text-ink-2"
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
                <div className="flex flex-wrap items-baseline gap-x-2 text-xs">
                  <span
                    style={{ color: "var(--color-flag)" }}
                    className="font-mono text-[10px] tracking-[0.08em] uppercase"
                  >
                    {hit.keyword}
                  </span>
                  <span className="font-medium text-ink">
                    {speakerName(hit.utterance.participant)}
                  </span>
                </div>
                <p className="text-sm break-words text-ink-2">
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
