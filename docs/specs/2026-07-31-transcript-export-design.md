# Design: Transcript Export

**Date:** 2026-07-31
**Status:** Approved and implemented in `24061d8`
**Repo state when written:** `f8b8fa8`, 310 tests (the default branch was still
named `master`; it was renamed to `main` on 2026-07-31)

> **As built, one deviation from §3:** four modules, not three.
> `src/lib/meeting/metrics.ts` was added to hold `elapsedSeconds` and the
> talk-share maths, which were previously private to `page.tsx` and
> `TalkTimeMeter`. Duplicating them into the report would have created exactly
> the drift §7 lists as a risk, so both the UI and the report now read one
> implementation.

## 1. Why

The product promise is that a participant "walks out with a categorized raw
transcript." The app renders that today but offers no way to take it away —
the meeting evaporates when the process restarts, because state is in-memory
by design. Export closes the loop and is the natural end of the funnel the
keyword panel already starts.

It is also the cleanest demo beat available: *paste a link → watch it happen →
download the report*, entirely without a Recall account when run against a
replay.

## 2. Scope

**In scope**
- A **meeting report** assembled from `MeetingState`, downloadable as
  **Markdown** (humans) or **JSON** (machines).
- Export available **at any time** — live, post-call, and for `replay-*` ids.
- Report contents, in order: header (bot id, date, duration, participant
  count) → speaker stats (utterances, talk seconds, share %) → keyword hits
  grouped by term → chat log → full timestamped transcript with flagged lines
  marked.
- The active keyword list at export time determines categorization.
- Tests for the pure builder + both formatters, and for the UI affordance.

**Out of scope**
- PDF/DOCX (no dependency is worth it here), SRT/VTT subtitle formats, email
  or cloud delivery, server-side persistence of generated reports, and any
  LLM summarization — the repo stays model-free on purpose.

## 3. Architecture

Deliberately **client-side, zero new dependencies, zero new API surface.**

```
MeetingState  ──► buildMeetingReport(state, keywords)  ──► MeetingReport   (pure)
                                                            │
                                    ┌───────────────────────┴───────────────┐
                                    ▼                                       ▼
                          renderReportMarkdown(report)            JSON.stringify(report)
                                    │                                       │
                                    └──────────► Blob + <a download> ◄──────┘
```

- `src/lib/meeting/report.ts` — `buildMeetingReport(state, keywords)` returns a
  `MeetingReport` object. Pure, no I/O, no DOM. This is the seam a customer
  reuses server-side or pipes into an LLM.
- `src/lib/meeting/report-markdown.ts` — `renderReportMarkdown(report): string`.
  Pure string in, string out.
- `src/components/ExportMenu.tsx` — the affordance; creates a Blob, triggers a
  download, revokes the object URL.

**Why client-side:** the browser already holds the full folded state, so a
server round-trip would rebuild what the client has. It also means export works
identically for replay sessions and needs no auth decision.

## 4. Decisions (defaults chosen — flag any you disagree with)

1. **Filename:** `meeting-<botId>-<YYYY-MM-DD>.md` / `.json`. Bot id first so
   files sort by meeting; date for humans scanning a downloads folder.
2. **Timestamps:** `m:ss` relative offsets via the existing `formatTimestamp`
   (floors), consistent with the on-screen transcript. Wall-clock times appear
   only in the header, from the status entries.
3. **Flagged lines in Markdown** are marked with the matched terms in bold
   brackets at line start, e.g. `**[blocker]** 0:32 Marcus Webb: …` — greppable
   and readable without rendering.
4. **JSON shape mirrors `MeetingReport` exactly** — no separate wire format to
   drift. It embeds the keyword list used, so a consumer knows how it was
   categorized.
5. **Placement:** in the vitals panel, right of the stats — always visible,
   consistent live and post-call. A small `Export ▾` with two items.
6. **Empty meeting:** the button stays enabled and produces a valid report with
   zero utterances and an explicit "No transcript captured" line, rather than
   being disabled with no explanation.
7. **Partial utterance is excluded** — an in-flight partial is not a
   transcript line. Noted in the JSON as `partialInFlight: true` so a consumer
   knows the export happened mid-sentence.
8. **No clipboard button** — a download is the ask; a second affordance is
   surface without a use case.

## 5. Error handling

- Blob/URL creation is wrapped; failure surfaces an inline error on the menu
  ("Could not build the export"), never an unhandled rejection.
- The object URL is revoked after the click to avoid a memory leak on repeated
  exports.
- A meeting with no `botId` yet (no status seen) exports as `meeting-unknown-…`
  rather than failing.

## 6. Testing

- `buildMeetingReport`: speaker stats match `talkTimeSeconds`; shares sum to
  100 when there is talk time; keyword hits carry term + speaker + timestamp;
  chat and participants included; empty state produces a valid report;
  partial excluded but flagged.
- `renderReportMarkdown`: header/section order stable; flagged lines carry the
  bracket marker; timecodes use `m:ss`; no unescaped Markdown control
  characters from transcript text.
- `ExportMenu`: renders both options; clicking triggers a download with the
  expected filename; keyboard accessible; error path shows the message.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Transcript text containing Markdown syntax breaks the document | Escape on render; test with `**`, `#`, backticks and pipes in utterance text |
| Report drifts from what's on screen | Both derive from the same `MeetingState` and the same `formatTimestamp`; the builder is pure and tested |
| Feature looks like scope creep at interview | It is the promised end of the funnel and adds no dependency and no route — say exactly that |

## 8. Deliverable

Three new modules (builder, markdown renderer, menu component) with tests, one
change to the vitals panel to mount the menu, and a README extension-points row
naming `buildMeetingReport` as the "pipe your meeting into your own system"
seam.
