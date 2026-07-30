# Design: Recall.ai Real-Time Meeting Copilot (DXE Interview Demo)

**Date:** 2026-07-30
**Status:** **AS-BUILT** — approved, implemented, and verified against a live
Recall account and a real Google Meet call. Sections below carry inline
`As-built:` notes wherever the shipped system differs from the original design.
**Constraint:** 24-hour build window from test-account activation. Demoed live on a call.

## 0. As-Built Amendments (summary)

The design below is preserved as written, annotated rather than rewritten, so
the delta between "designed" and "shipped" stays legible. Every amendment was
owner-approved during plan review (rounds 1–4) or forced by live verification in
Task 18. Numbering matches the plan's "Declared deviations/amendments" block in
`docs/plans/2026-07-30-recall-realtime-copilot.md`.

**Design-time amendments (1–13, approved in plan review):**

| # | Amendment | Sections affected |
|---|---|---|
| 1 | Module paths: `lib/events/*` → `src/lib/meeting/*`; also `src/lib/recall/*`, `src/lib/insights/*`, `src/lib/replay/*` | §3 |
| 2 | "auth" is no longer wholly out of scope: shared-secret bearer auth guards mutating + list REST routes (still no user accounts) | §2, §5.8 |
| 3 | In-meeting chat (`participant_events.chat_message`) added to the live view | §2, §4 |
| 4 | Partial transcripts (`transcript.partial_data`) rendered, beyond the designed finals-only pane | §2, §4 |
| 5 | The bundled demo session and the raw event envelopes are **hand-authored**, not captured | §2, §7 |
| 6 | `listBots()` + a home-page bot list added | §2, §3 |
| 7 | Canonical docs directory is lowercase `docs/` | §9 |
| 8 | The private interview brief is gitignored and never entered git history | §9 |
| 9 | Only the Svix-signed status endpoint verifies a signature; the real-time endpoint authenticates with a shared **query-string token**, because Recall's `realtime_endpoints` config is URL-only | §3, §5.8, §6 |
| 10 | "Dedupe by event id" applies to status events (by delivery id). Real-time events carry no delivery id, so duplicates are dropped by the reducer via `Utterance.id` | §6 |
| 11 | The LLM seam is not a separate `onUtterance` hook — it is realized as the **reducer / `useMeeting` fold seam** plus the post-call transcript route | §2 |
| 12 | Two payload shapes shipped as explicit `(proposed — confirm)` guesses with named confirming and fix tasks | §4 |
| 13 | Live-capture PII is gitignored and never committed | §5.8 |

**Live-verification amendments (Task 18 — none of these were knowable from
mocked tests):**

| Commit | Change | Sections affected |
|---|---|---|
| `b1b024d` | Recall/Svix delivers **Standard-Webhooks** header names (`webhook-id`/`webhook-timestamp`/`webhook-signature`), not `svix-*`. Both families are now accepted, with same-family binding | §4, §6 |
| `72d4263` | The default `recallai_streaming` config emits **zero** partials and buffers finals for minutes; `mode: "prioritize_low_latency"` is required for a real-time pane | §4, §5.4, §8 |
| `990d9cd` | Low-latency mode **requires** `language_code`, and accepts exactly `"en"` | §4, §5.4 |
| `e551efa` | Status webhooks **arrive out of order**; status entries are ordered by `updatedAt`, not arrival | §6 |

Also confirmed live (amendment 12 closed, no fix needed): chat text is nested at
`data.data.data.text`, and the post-call transcript download is an array of
`{ participant, words: [{ text, start_timestamp, end_timestamp }] }`.

## 1. Concept & Customer Story

A real-time meeting copilot dashboard: paste a Google Meet URL, a Recall bot joins,
and the dashboard streams the meeting live — transcript utterances with speaker
labels, a talk-time balance meter, participant join/leave timeline, and keyword
flags — then flips to post-call mode with the recording and full transcript.

**Why this topic (the graded "relevance" answer):** Recall's customers are teams
building meeting-intelligence products — notetakers, sales coaching, interview
intel. Every one of them must first solve the same plumbing: get a bot into the
call, consume real-time transcript webhooks, fan events out to a browser, and
retrieve media afterward. This demo IS that plumbing, kept deliberately
LLM-free so the Recall API is the star and customers can graft their own AI onto
a clearly marked extension seam. That is exactly what a "demo app for customers
to extend off of" should be.

## 2. Scope

**In scope**
- Create/join: form → `POST /api/bots` → Recall Create Bot (Google Meet URL,
  real-time transcription enabled, webhook realtime endpoint).
  *As-built (amendment 2): the UI form posts through a Next.js Server Action
  calling `createBot` directly, so the app token never reaches the browser;
  `POST /api/bots` is the equivalent bearer-gated REST route for curl and
  extension use. A bearer-gated `GET /api/bots` list route was added
  (amendment 6), powering a home-page bot list.*
- Live view (per bot):
  - Streaming transcript pane: finalized utterances, speaker names, timestamps.
    *As-built (amendment 4): interim `transcript.partial_data` results are also
    rendered, dimmed, after the last final utterance — a single
    last-writer-wins slot, so simultaneous speakers overwrite each other's
    partial.*
  - **Chat feed** *(as-built addition, amendment 3)*: in-meeting chat messages
    from `participant_events.chat_message`, rendered as their own section.
  - Talk-time meter: % share per speaker, updates per utterance.
  - Participant timeline: join/leave events.
  - Keyword flags: user-configurable keyword list (e.g. "action item",
    "pricing", "blocker"); matching utterances get highlighted and collected
    in a side panel. Pure string/regex matching — no LLM.
  - Bot status timeline (joining → in call → recording → done/fatal).
- Post-call view: recording playback (video URL from media shortcuts), full
  transcript fetch, per-speaker stats summary.
- **Replay mode (demo insurance):** every incoming webhook event is appended to
  a JSONL session log; a bundled recorded session can be replayed through the
  identical pipeline. If ngrok/Meet misbehaves during the interview call, the
  demo still runs end-to-end offline.
  *As-built (amendment 5): the bundled session `fixtures/demo-session.jsonl` is
  **hand-authored** from published payload shapes with three fictional
  speakers, not captured from a live call — a captured session would have
  carried real-meeting PII into a public repo. Any real captured session is
  still replayable via `startReplay(sessionPath)`, which was exercised against
  the Task 18 live session before that session was deleted.*
- Tests: Vitest unit tests for the event reducer, keyword matcher, and Recall
  client (mocked HTTP).
- Docs: README (what/why/quickstart/architecture diagram/extension points),
  `.env.example`, `Docs/` folder for mistakes-and-fixes log per user standards.

**Out of scope (documented as extension points, not built)**
- LLM summaries/action items (seam: `onUtterance` hook + post-call transcript).
  *As-built (amendment 11): no separate `onUtterance` hook was needed. Every
  event already passes through one pure fold, so the seam is
  `src/lib/meeting/reducer.ts` (server-side, per event) and
  `src/lib/meeting/use-meeting.ts` (the browser fold of the same reducer), plus
  `src/app/api/bots/[botId]/transcript/route.ts` for the post-call transcript.
  Adding a hook interface would have been a second seam for the same fold.*
- Calendar auto-scheduling, multi-platform support beyond Meet (API supports
  them; noted in README).
- Persistence/DB, auth, multi-user. Demo is single-process, in-memory.
  *As-built (amendment 2): "auth" is partially in scope after all — a shared
  bearer secret gates `POST /api/bots`, `GET /api/bots`, and `POST /api/replay`,
  and a shared query token gates the real-time webhook (amendment 9). All
  comparisons go through `crypto.timingSafeEqual` helpers in `src/lib/auth.ts`.
  There are still no user accounts and no multi-user model; per-bot read routes
  remain unauthenticated (see §5.8).*
- Output Media / interactive avatars.

## 3. Architecture

Next.js 15 (App Router) + TypeScript, single repo. Tailwind for styling.
*As-built: `create-next-app` installed Next 16.2.12 / React 19.2.4 — a major
ahead of the design's assumption. No design change followed; the App Router
contracts used here (route handlers, Server Actions, `params` as a Promise) are
the same.*

**As-built diagram** (amendment 1 — module paths moved under `src/lib/meeting`,
`src/lib/recall`, `src/lib/insights`, `src/lib/replay`; amendment 9 — the two
webhook endpoints authenticate differently):

```
Browser (React dashboard)
   │  Server Actions                        create bot / start replay
   │                                        (app token never ships to the browser)
   │  EventSource  GET /api/bots/:botId/events              (SSE, Last-Event-ID resume)
   │  fetch        GET /api/bots/:botId , /api/bots/:botId/transcript
   ▼
Next.js server
   ├─ src/lib/env.ts                  Zod-validated, server-only env
   ├─ src/lib/auth.ts                 timingSafeEqual bearer + query-token checks
   ├─ src/lib/recall/client.ts        typed Recall API client (create bot, get bot,
   │                                  media shortcuts) + TRANSCRIPT_PROVIDER
   ├─ src/lib/recall/events.ts        Zod schemas + normalizer → MeetingEvent
   ├─ src/lib/meeting/store.ts        in-memory session store on globalThis:
   │                                  Map<botId, {events, state, subscribers}>
   │                                  + pub/sub event bus feeding SSE subscribers
   ├─ src/lib/meeting/reducer.ts      pure reducer: (MeetingState, MeetingEvent) →
   │                                  MeetingState  ← unit-test target
   ├─ src/lib/meeting/session-log.ts  append-only sessions/<botId>.jsonl
   ├─ src/lib/meeting/use-meeting.ts  browser fold of the SAME reducer
   ├─ src/lib/insights/keywords.ts    pure keyword matcher  ← unit-test target
   ├─ src/lib/replay/engine.ts        streams a JSONL session through dispatch()
   ├─ src/app/api/webhooks/recall/status    Svix signature verify (svix-* OR
   │                                        webhook-* headers) + delivery-id dedupe
   ├─ src/app/api/webhooks/recall/realtime  shared query-token auth (URL-only
   │                                        endpoint config — amendment 9)
   ├─ src/app/api/bots , src/app/api/bots/[botId]{,/events,/transcript}
   └─ src/app/api/replay
        ▲
        │  HTTPS webhooks (via a cloudflared or ngrok tunnel in dev/demo)
   Recall.ai  ──── bot ────►  Google Meet
```

**Real-time flow:** Recall webhook → auth (signature for status, query token for
real-time) → normalize to `MeetingEvent` → `dispatch()` appends to the in-memory
log, folds it into `MeetingState` with the pure reducer, and appends a JSONL
line → event bus → SSE push → the browser folds the same event with the same
reducer. One code path for live and replay.

## 4. Recall API Surface Used

| Capability | Endpoint / mechanism | As-built detail |
|---|---|---|
| Send bot to meeting | `POST /api/v1/bot/` with `meeting_url`, `recording_config` incl. real-time transcript + `realtime_endpoints` (webhook) | Auth is the **raw** API key in `Authorization` — no `Bearer`/`Token` prefix (a prefix yields 401). Base URL `https://${RECALL_REGION}.recall.ai/api/v1` |
| Transcription provider | `recording_config.transcript.provider` | `{ recallai_streaming: { mode: "prioritize_low_latency", language_code: "en" } }`. **Both options are load-bearing and were forced by live testing** — see below (`72d4263`, `990d9cd`) |
| Live transcript | `transcript.data` real-time webhook events | Plus `transcript.partial_data` for interim results (amendment 4) |
| Participant events | participant join/leave real-time events | Plus `participant_events.chat_message` (amendment 3); chat text nests at `data.data.data.text` — **confirmed live** |
| Bot lifecycle | bot status-change webhooks (Svix-signed) | Endpoint is **dashboard-registered only** (Recall exposes no API for webhook endpoints). Signature headers arrive as `webhook-*`, not `svix-*` — see below (`b1b024d`) |
| Recording + transcript retrieval | `GET /api/v1/bot/:id/` → `media_shortcuts` (video/transcript URLs) | `recordings[0].media_shortcuts.video_mixed.data.download_url` and `...transcript.data.download_url`; both are pre-signed and expire. The transcript download is an array of `{ participant, words: [{ text, start_timestamp, end_timestamp }] }` — **confirmed live** |

Exact payload shapes, provider choice for transcription (Recall.ai streaming
vs. Meet captions), and region base URL are **verified against live docs in the
plan phase** — not assumed from memory.

**As-built (Task 18 live verification).** Docs-phase verification was necessary
but not sufficient. Three of the five rows above changed only after real traffic:

- `b1b024d` — the status endpoint required `svix-id`/`svix-timestamp`/
  `svix-signature` and returned 401 *before* verifying. Recall's Svix deployment
  sends the Standard-Webhooks names `webhook-id`/`webhook-timestamp`/
  `webhook-signature`, so every genuine delivery was rejected with a valid
  signature. Both families are now accepted, bound to one family per delivery.
- `72d4263` — with `{ recallai_streaming: {} }` Recall buffered 130 s of speech
  into one `transcript.data` of 126 words and emitted **zero** partials. The
  designed "real-time" pane was, in practice, not real-time.
  `mode: "prioritize_low_latency"` fixed it (202 partials + 36 finals on the
  next bot).
- `990d9cd` — low-latency mode makes `language_code` mandatory (HTTP 400
  without it) and accepts exactly `"en"`; `"en-US"` and `"english"` are
  rejected.

Amendment 12's two `(proposed — confirm)` shapes — chat text nesting and the
transcript download JSON — were both **confirmed correct** by the live run, so
their conditional fix tasks never fired.

## 5. Decisions (defaults chosen — flag if you disagree)

1. **SSE, not WebSocket, browser-side.** One-directional stream; SSE is simpler
   in Next.js route handlers and plenty for a demo.
2. **In-memory store, no DB.** Single-process demo; restart loses live state but
   JSONL logs persist sessions. Stated plainly in README.
3. **ngrok** for exposing the webhook endpoint in dev/demo.
   *As-built: the live run used a **cloudflared quick tunnel**
   (`cloudflared tunnel --url http://localhost:3000`) instead — ngrok was not
   installed and requires an account, while a quick tunnel requires neither.
   Either works; both hand out a hostname that rotates on restart, which
   requires updating `PUBLIC_WEBHOOK_URL` **and** the dashboard webhook
   endpoint, and creating a new bot (a bot's realtime endpoint is fixed at
   creation). Documented as two supported options in the README.*
4. **Transcription provider: Recall.ai's own streaming transcription** (keeps
   the demo all-Recall, no third-party transcription keys); fall back to Meet
   captions if the test account doesn't include it.
   *As-built: the fallback was never needed — the account had
   `recallai_streaming`. What it did need was explicit configuration:
   `mode: "prioritize_low_latency"` plus `language_code: "en"` (see §4). The
   provider remains a single exported constant `TRANSCRIPT_PROVIDER` in
   `src/lib/recall/client.ts`, and the create-bot request assertions reference
   the constant rather than a literal, so a swap does not ripple — only the two
   tests that deliberately pin the live-verified wire shape would change.*
5. **Keyword list editable in the UI**, seeded with 3–4 defaults; no config file.
6. **Tailwind + minimal component styling** — presentable, not polished.
7. **Vitest** for tests; no E2E framework (manual E2E checklist in README).
8. **Security floor:** API key server-side only via validated env, webhook
   signature verification, no PII in logs beyond what the demo displays,
  `.env` gitignored, `.env.example` committed.
   *As-built (amendments 2, 9, 13):*
   - *"Webhook signature verification" applies to the **status** endpoint only.
     Recall's `realtime_endpoints` config is URL-only — there is no header slot
     — so the real-time endpoint authenticates with a shared token in the
     `token` query parameter, compared with `crypto.timingSafeEqual`. The token
     therefore appears in tunnel and access logs; rotation plus a new bot is the
     mitigation, and this is named in the README limitations.*
   - *Mutating and list REST routes are bearer-gated with `APP_API_TOKEN`.
     Per-bot **read** routes (`GET /api/bots/:botId`, the SSE stream, the
     transcript proxy) are deliberately unauthenticated, because the browser's
     `EventSource` cannot send an `Authorization` header. Those routes return
     full `MeetingState`, i.e. real transcript PII, keyed only by a bot id that
     rides in log-visible URLs. Named explicitly in the README limitations, not
     softened.*
   - *Media and transcript downloads are proxied server-side so the API key
     never reaches the browser.*
   - *Live-capture PII (`fixtures/raw/captured.*`) and `sessions/*.jsonl` are
     gitignored and were deleted after the live run. The committed repository
     contains only synthetic, hand-authored data. Session logs have no TTL —
     disposal is an explicit operator step, and recording consent is the
     operator's responsibility.*

## 6. Error Handling

- Bot failure states (`fatal`, waiting-room rejection, recording denied) render
  in the status timeline with the Recall-provided sub-code and a human hint.
  *As-built (`e551efa`): status entries are ordered by their own `updatedAt`,
  not by arrival — **status webhooks arrive out of order**. The live run
  delivered `in_waiting_room` (02:14:42) after `in_call_not_recording`
  (02:14:45), so the timeline's last row — which an operator reads as "what is
  happening now" — was stale, and a bot waiting to be admitted looked like it
  was still connecting. Insertion is stable on equal timestamps.*
- Webhook handler: reject bad signatures (401), dedupe by event id, never throw
  to Recall (always 200 after validation to avoid retry storms; log failures).
  *As-built (amendments 9, 10):*
  - *"Reject bad signatures" is the status endpoint's contract; the real-time
    endpoint rejects a bad **query token** with the same 401. Signature headers
    are read from either the `svix-*` or the `webhook-*` family, all three
    headers of one family required (`b1b024d`).*
  - *"Dedupe by event id" is scoped to status events, keyed by the Svix
    delivery id in a capped, process-local `Set`. Real-time events carry no
    delivery id, so duplicate transcripts are dropped one layer down by the
    reducer via `Utterance.id`, which keeps talk-time from inflating. The
    status dedupe set is not restart- or instance-safe; a duplicate across a
    restart would be re-dispatched.*
  - *400 is returned only for a body that is not valid JSON; a body that parses
    but that the normalizer rejects returns 200 and is logged and skipped.*
- SSE reconnect with `Last-Event-ID` replay from the in-memory log.
- Recall client: typed errors, single retry on 5xx, no retry on 4xx.

## 7. Testing

- Reducer: table-driven tests over recorded event fixtures (join, utterances,
  leave, done).
  *As-built (amendment 5): the fixtures are **hand-authored**, not recorded —
  `fixtures/raw/*.json` envelopes plus `fixtures/demo-session.jsonl`. Recording
  a real session would have put meeting PII in a public repo. The cost of
  hand-authoring is that a fixture-only suite proves internal consistency, not
  wire compatibility — which is exactly the gap Task 18 existed to close, and
  exactly where all four live defects were found.*
- Keyword matcher: case-insensitivity, word boundaries, multi-keyword.
- Recall client: mocked fetch — auth header, error mapping.
- Manual E2E checklist in README (live Meet run + replay run).

*As-built totals: 224 tests across 25 files (`npm test`), covering the reducer,
keyword matcher, normalizer, session log, store, all seven route handlers,
the replay engine, the `useMeeting` hook, and every React component.
`npm run build` and `npm run lint` are clean. The live smoke ran once end to
end: 202 `transcript.partial_data`, 36 `transcript.data`, 4 joins, 2 leaves,
2 chat messages, a 7:59 recording, and a 28 KB downloaded transcript, all
rendered; the captured session then replayed successfully before being
deleted.*

## 8. Risks

| Risk | Mitigation | As-built outcome |
|---|---|---|
| Live demo fails (ngrok, Meet, account limits) | Replay mode is a first-class feature, rehearsed before the call | Held. ngrok was unavailable; a cloudflared quick tunnel substituted with no code change. Replay was exercised on both the bundled fixture and the captured live session |
| Test account lacks Recall streaming transcription | Fallback to `meeting_captions`; abstraction keeps it a config change | Fallback not needed — but the abstraction paid off anyway: the two live-forced provider fixes (`72d4263`, `990d9cd`) were one-constant edits with zero test changes |
| 24h scope creep | Post-call analytics kept to per-speaker stats; keyword panel is the only "insight" feature | Held. The only in-scope additions were chat, partials, and the bot list (amendments 3, 4, 6) |
| *(unforeseen)* Mocked tests pass while the real API disagrees | — | **Materialized.** A fully green suite missed four real defects; only the live run found them. Logged in `docs/mistakes-and-fixes.md` and surfaced in the README |

## 9. Deliverable Shape

Public GitHub repo: `README.md` (hero: what/why + architecture diagram +
90-second quickstart + extension-points section), `docs/specs/` (this design),
`Docs/mistakes-and-fixes.md`, clean conventional commits.

*As-built (amendments 7, 8): the canonical docs directory is lowercase `docs/`
(macOS case-insensitive filesystem), so the mistakes log is at
`docs/mistakes-and-fixes.md`. The private interview brief is gitignored and
never entered git history. The README additionally carries a "what the live
smoke caught" section and an explicit limitations section. No screenshot is
committed; the README marks the hero image slot with an HTML comment rather
than referencing a file that does not exist.*
