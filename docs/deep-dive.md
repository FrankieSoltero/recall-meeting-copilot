# Deep dive

Everything behind the [README](../README.md): why the demo is shaped this way,
how the pipeline fits together, where a customer would extend it, exactly which
Recall API surface it touches, what a live run against a real meeting caught
that a green test suite did not, and what it deliberately does not do.

- [Why this demo](#why-this-demo)
- [Architecture](#architecture)
- [The interface](#the-interface)
- [Extension points](#extension-points)
- [Recall API surface used](#recall-api-surface-used)
- [Testing](#testing)
- [What the live smoke caught](#what-the-live-smoke-caught)
- [Limitations](#limitations)

## Why this demo

Recall's customers are teams building meeting-intelligence products —
notetakers, sales coaching, interview intel. Every one of them has to solve the
same plumbing before they can build anything differentiated: get a bot into the
call, subscribe to the right real-time events, authenticate and verify inbound
webhooks, fan those events out to a browser without losing or double-counting
anything, and retrieve the recording and transcript afterward.

This demo *is* that plumbing, and it is deliberately **LLM-free**. There is no
model call anywhere in the repo. The "insight" layer is a pure keyword matcher
(`src/lib/insights/keywords.ts`) that exists precisely to mark where a customer
grafts their own AI on. Keeping the app model-free means the Recall API is the
only interesting thing in it, and the extension seams stay visible instead of
being buried under prompt engineering.

It was also run against a live Google Meet call with real bots, which found four
defects that a fully green mocked test suite could not — see
[What the live smoke caught](#what-the-live-smoke-caught).

## Architecture

Next.js 16 App Router (`src/` dir), React 19, TypeScript strict, Tailwind, Zod,
`svix`, Vitest. Single process, no database. The runtime dependency list is
exactly `next`, `react`, `react-dom`, `svix`, `zod` — the interface described
below adds no library to it; the timeline, the tabbed rail, the export and the
palette are plain React and CSS custom properties.

```
Browser (React dashboard)
  │  src/components/MeetingTimeline.tsx  ONE shared time axis: speech, keyword
  │                                      hits, joins/leaves, chat — the live view
  │  src/components/ContextTabs.tsx      Flags / People / Chat tabbed rail, each
  │                                      with a count; ARIA tabs + arrow/Home/End
  │  src/components/ExportMenu.tsx       Blob + <a download> → .md / .json
  │  src/lib/meeting/phase.ts            statuses → meeting phase + pill label
  │  src/lib/meeting/format.ts           formatTimestamp / formatDuration / speakerName
  │  src/lib/meeting/metrics.ts          elapsed + talk shares, read by UI AND export
  │  src/lib/meeting/report.ts           MeetingState → MeetingReport (pure)
  │  src/lib/meeting/report-markdown.ts  MeetingReport → Markdown (pure)
  │  src/lib/meeting/speaker-color.ts    participant id → speaker colour token
  │  src/app/globals.css                 the design tokens every colour resolves to
  │
  │  Server Actions        create bot / start replay (app token never ships to the browser)
  │  EventSource           GET /api/bots/:botId/events   (SSE)
  │  fetch                 GET /api/bots/:botId , GET /api/bots/:botId/transcript
  ▼
Next.js server
  ├─ src/lib/env.ts                     Zod-validated, server-only env
  ├─ src/lib/auth.ts                    timingSafeEqual bearer + query-token checks
  ├─ src/lib/recall/client.ts           typed Recall client (create bot, get bot,
  │                                     media shortcuts), TRANSCRIPT_PROVIDER
  ├─ src/lib/recall/events.ts           Zod schemas + normalizer → MeetingEvent
  ├─ src/lib/meeting/store.ts           in-memory Map<botId, {events, state, subs}>
  │                                     + pub/sub bus feeding SSE
  ├─ src/lib/meeting/reducer.ts         pure (MeetingState, MeetingEvent) → MeetingState
  ├─ src/lib/meeting/session-log.ts     append-only sessions/<botId>.jsonl
  ├─ src/lib/insights/keywords.ts       pure keyword matcher (the LLM-free seam)
  ├─ src/lib/replay/engine.ts           replays a JSONL session through dispatch()
  ├─ app/api/webhooks/recall/status     Svix signature verify + delivery-id dedupe
  ├─ app/api/webhooks/recall/realtime   shared query-token auth
  ├─ app/api/bots , app/api/bots/[botId]{,/events,/transcript}
  └─ app/api/replay
       ▲
       │  HTTPS webhooks via a cloudflared/ngrok tunnel in dev
  Recall.ai ──── bot ────► Google Meet
```

**Walkthrough.** Recall delivers two independent streams: Svix-signed `bot.*`
status webhooks to a dashboard-registered endpoint, and per-bot real-time events
(`transcript.*`, `participant_events.*`) to the URL the app registers when it
creates the bot. Both route handlers authenticate first — signature verification
for status, a timing-safe query-token compare for real-time — then normalize the
payload into a single flat `MeetingEvent` union, so nothing downstream ever sees
a raw Recall envelope. `dispatch()` appends the event to that bot's in-memory
log, folds it into `MeetingState` with the pure reducer, appends a JSONL line to
`sessions/<botId>.jsonl`, and notifies SSE subscribers. The browser's
`EventSource` receives each event tagged with its log index and folds it with the
*same* reducer module, so server and browser cannot disagree about state, and a
dropped connection resumes exactly via `Last-Event-ID`. Replay reads a JSONL file
and calls the same `dispatch()`, which is why the demo path exercises real code
rather than a mock.

Because the browser holds the fully folded state, **export needs no server round
trip and no new route**: `buildMeetingReport(state, keywords)` runs client-side
over the same object every pane renders from, which is also why it works
identically for live calls, finished calls and replay sessions.

**Replay** defaults to the bundled synthetic fixture, but it will play back any
captured session file — including one from a real meeting — through the same
`dispatch()`, with non-status events paced 350 ms apart so it reads at
conversation speed:

```bash
curl -X POST http://localhost:3000/api/replay \
  -H "Authorization: Bearer $APP_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"sessionPath":"sessions/<botId>.jsonl"}'
```

## The interface

The meeting page is laid out as an instrument rather than a document. A
full-width **vitals strip** carries the bot id, the phase pill, one stacked
talk-time share bar, the elapsed / utterances / flags counts and the Export
menu on its first row; its second row, below a hairline, is the **status
stepper** — hint text is rendered for the current step, and past and future
steps carry theirs as a `title`. Below that sits the timeline beside the tabbed
rail. The timeline is the only scrolling region, so the page holds its shape as
events arrive — the page itself does not scroll at typical laptop sizes
(verified at 1440×900, 1280×800 and 1280×560).

The stepper used to be a card of its own directly below the vitals strip. Two
cards answering the same question ("how is this session doing right now?") cost
a row of chrome charged to the one region that genuinely grows, so it was folded
in; it now costs a hairline and reads as the same thought continued.

Live and post-call are two different readings of the same session, so they get
two different primary columns — the axis while it is happening, the record once
it is over — while the vitals strip and the tabbed rail stay put across both:

![Post-call view of the synthetic session: an ENDED phase pill, the completed status stepper through call_ended and done, per-speaker stats and the full transcript in place of the live axis, with the same vitals strip and tabbed Flags / People / Chat rail alongside](images/post-call-view.png)

*Post-call view of the same `fixtures/demo-session.jsonl` data, played through
the replay path. Where a real bot would show its recording, a replay session
says so explicitly — replay ids carry no Recall media. Note that the vitals
strip, the rail and the Export menu are unchanged from the live view; only the
primary column swapped.*

Four small modules exist to keep that honest:

- **`src/lib/meeting/phase.ts`** derives the phase pill from `state.statuses`
  (Connecting / Waiting to be admitted / Recording / Ended / Failed). The pill
  previously reported SSE socket liveness, which meant a finished meeting read
  "Live" for as long as the tab stayed open. Connection health is a genuinely
  different signal and is now a separate, quieter indicator shown only when it
  is degraded.
- **`src/lib/meeting/format.ts`** is the one time formatter. Six copies had been
  pasted around the components and they had drifted — three floored, two rounded
  — so the same utterance rendered `0:32` live and `0:33` post-call. There are
  now two documented functions, and the divergence is deliberate:
  `formatTimestamp` floors (a timestamp is a moment) and `formatDuration` rounds
  (a duration is a measured quantity).
- **`src/lib/meeting/metrics.ts`** owns the two derived numbers that appear in
  more than one place: elapsed time, and the largest-remainder talk-time shares.
  Both were previously private to the components that rendered them, which was
  fine until the exported report had to state the same figures — a report that
  disagrees with the screen it came from is worse than no report, so the
  arithmetic is stated once and read by both.
- **`src/lib/meeting/speaker-color.ts`** owns speaker → colour assignment as a
  pure function of the participant id, returning a `var(--color-speaker-N)`
  reference, so a participant keeps one colour across the axis, the transcript,
  the share bar and chat.

Every colour the UI paints resolves to a custom property declared in one block
at the top of `src/app/globals.css` (surface / speakers / semantic, light and
dark). No component contains a hardcoded hex.

## Extension points

Nothing below is built — these are the seams, with the file you would open.

| Extension | Seam | File |
|---|---|---|
| **Swap the keyword matcher for an LLM** | Every utterance passes through one pure fold. Add the model call at the reducer (server-side, per event) or at the browser fold, and/or run it once over the post-call transcript. `matchKeywords` has exactly two call sites. | `src/lib/meeting/reducer.ts`, `src/lib/meeting/use-meeting.ts`, `src/lib/insights/keywords.ts`, `src/app/api/bots/[botId]/transcript/route.ts` |
| **Pipe a meeting into your own system** | `buildMeetingReport(state, keywords)` folds the whole meeting — speaker stats, keyword hits, chat, timestamped transcript — into one plain JSON-safe object. It is pure: no I/O, no DOM, no clock, no model, so the same call that backs the in-app download runs unchanged in a queue worker, a webhook handler, or as the prompt-assembly step in front of your own LLM. Markdown is one formatter layered on it (`renderReportMarkdown`); add your own the same way. | `src/lib/meeting/report.ts`, `src/lib/meeting/report-markdown.ts` |
| **Post-call summary / action items** | The full transcript is already proxied server-side as JSON, and per-speaker stats are already computed. Feed either to a model and render another section. | `src/app/api/bots/[botId]/transcript/route.ts`, `src/components/PostCallPanel.tsx` |
| **Other meeting platforms (Zoom, Teams, Webex)** | Recall takes the platform from the meeting URL — nothing else in the app is Meet-specific. Widen the URL validation and the placeholder text. | `src/app/actions.ts` (`meetingUrlSchema`), `src/components/JoinForm.tsx` |
| **Different / async transcription** | `TRANSCRIPT_PROVIDER` is a single exported constant, and the create-bot body assertion references the constant rather than a literal, so a swap does not ripple through the request tests — only the two tests that deliberately pin the live-verified wire shape need updating. Async (post-call) transcription instead of streaming drops the `realtime_endpoints` block and reads the transcript from `media_shortcuts` when the bot reaches `done`. | `src/lib/recall/client.ts` |
| **Calendar auto-join** | `createBot(meetingUrl)` is a plain async function with no HTTP coupling. A scheduler or calendar webhook can call it directly; the dashboard already lists every bot in the store. | `src/lib/recall/client.ts`, `src/lib/meeting/store.ts` (`listBots`) |
| **Persistence** | `dispatch()` is the single write point, and the JSONL log is already an append-only event stream. Swapping the in-memory `Map` for a database is a change to one module. | `src/lib/meeting/store.ts`, `src/lib/meeting/session-log.ts` |
| **Rebrand the whole UI** | Every colour resolves to a CSS custom property declared in one block — surface, speakers, semantic, light and dark. No component names a hex, so restyling the whole app means editing that one block and nothing else. | `src/app/globals.css` |
| **A different speaker palette** | One pure function maps a participant id to a colour slot and returns a `var(--color-speaker-N)` reference. Adding a fourth speaker colour is a token in `globals.css` plus widening the count and the index union here — no component changes, because no component names a speaker colour. | `src/lib/meeting/speaker-color.ts`, `src/app/globals.css` |

## Recall API surface used

Base URL `https://${RECALL_REGION}.recall.ai/api/v1`. Auth is the **raw** API key
in the `Authorization` header — no `Bearer`/`Token` prefix (adding one returns
401).

| Capability | Endpoint / mechanism | Implemented in |
|---|---|---|
| Send a bot to a meeting | `POST /bot/` with `meeting_url`, `bot_name`, and `recording_config` carrying `transcript.provider` + `realtime_endpoints` | `src/lib/recall/client.ts` |
| Streaming transcription | `recording_config.transcript.provider = { recallai_streaming: { mode: "prioritize_low_latency", language_code: "en" } }` | `src/lib/recall/client.ts` (`TRANSCRIPT_PROVIDER`) |
| Real-time transcript events | `transcript.data` (final) and `transcript.partial_data` (interim) webhooks | `src/app/api/webhooks/recall/realtime/route.ts` |
| Real-time participant events | `participant_events.join`, `participant_events.leave`, `participant_events.chat_message` webhooks | same |
| Bot lifecycle | `bot.*` status webhooks, Svix-signed, endpoint registered in the dashboard | `src/app/api/webhooks/recall/status/route.ts` |
| Recording + transcript retrieval | `GET /bot/{id}/` → `recordings[0].media_shortcuts.video_mixed.data.download_url` and `...media_shortcuts.transcript.data.download_url` | `src/lib/recall/client.ts` (`getBot`) |
| Transcript download | server-side `GET` on the pre-signed transcript URL, proxied to the browser so the key never leaves the server | `src/app/api/bots/[botId]/transcript/route.ts` |

Payload shapes are normalized in `src/lib/recall/events.ts`; hand-authored
envelope fixtures for each subscribed event type live in `fixtures/raw/`.

## Testing

```bash
npm test        # 389 tests across 35 files, Vitest
npm run build   # clean
npm run lint    # clean
```

Unit and route tests cover the reducer (including duplicate-utterance dedupe and
purity), the keyword matcher, the Recall client against a mocked `fetch`, the
event normalizer against every fixture envelope, the session log, the store's
pub/sub, all seven route handlers (401 on bad token, 401 on bad signature, 400
on unparseable JSON, dedupe, SSE replay/resume/heartbeat/disconnect), the replay
engine, and every React component and the `useMeeting` hook under jsdom. The UI
modules are covered on the same terms: the shared-axis timeline's ordering and
keyword highlighting, the tabbed rail's counts, ARIA tab wiring and
arrow/Home/End keyboard navigation, the phase derivation (including an
unrecognized newest status code), the two time formatters, and the speaker
colour assignment. The export path is covered end to end: the pure report
builder (stats, grouping, partial exclusion, empty meeting), the Markdown
renderer — including that transcript text containing `**`, backticks, pipes,
brackets and raw HTML cannot corrupt the document — and the menu itself (both
formats, filenames, object-URL revocation, keyboard dismissal, error path).

**Verify the auth boundary by hand:**

```bash
curl -i -X POST http://localhost:3000/api/bots -d '{"meetingUrl":"https://meet.google.com/abc-defg-hij"}'   # 401
curl -i -X POST "http://localhost:3000/api/webhooks/recall/realtime?token=wrong" -d '{}'                    # 401
curl -i -X POST http://localhost:3000/api/webhooks/recall/status -d '{}'                                    # 401
```

**Live smoke.** The app was run end-to-end against a real Google Meet call with
real Recall bots. That run produced 202 `transcript.partial_data` events, 36
`transcript.data` events, 4 participant joins, 2 leaves, 2 chat messages, a 7:59
recording, and a 28 KB downloaded transcript — all of which the app rendered.
Both payload shapes that had been *guessed* from the docs were confirmed correct
by that run: chat text really is nested at `data.data.data.text`, and the
post-call transcript download really is an array of
`{ participant, words: [{ text, start_timestamp, end_timestamp }] }`. The
captured session was then replayed through the replay path successfully.

## What the live smoke caught

The mocked suite was fully green (214 tests) at the last commit before the live
run. It still missed four real defects, every one of them a place where the
app's model of the API differed from the API. This is the most useful thing in
the repo, so it is written down rather than quietly fixed.

**1. Recall signs status webhooks with Standard-Webhooks header names, not
`svix-*`.** (`b1b024d`)
The status route required `svix-id` / `svix-timestamp` / `svix-signature` and
returned 401 *before* attempting verification. Recall's Svix deployment actually
sends `webhook-id` / `webhook-timestamp` / `webhook-signature`. Every real
delivery was rejected — with a perfectly valid signature. Reproduced locally
byte-for-byte: same body, same secret, `webhook-*` → 401, `svix-*` → 200. The
route now accepts either family, requiring all three headers of *one* family so
a stray header cannot splice a half-valid triple, and re-verified against live
deliveries (401 → 200). Lesson: a signature library's canonical header names are
not necessarily the ones on the wire.

**2. Default `recallai_streaming` config emits zero partials and buffers for
minutes.** (`72d4263`)
With `{ recallai_streaming: {} }`, Recall buffered **130 seconds** of continuous
speech into a *single* `transcript.data` event of 126 words and sent **zero**
`transcript.partial_data` events. A dashboard whose entire premise is
"real-time" showed an empty pane for over two minutes and then dumped one block.
The default mode optimizes accuracy, not latency. Fixed by setting
`mode: "prioritize_low_latency"`, which produces granular finals plus live
partials — the next bot streamed 202 partials and 36 finals. Note that
`recording_config` is fixed at bot creation, so verifying this needs a *new*
bot, not a reconfigured one.

**3. Low-latency mode requires `language_code`, and only accepts `"en"`.**
(`990d9cd`)
Adding `mode: "prioritize_low_latency"` alone made create-bot fail with HTTP 400:
`"language_code other than english is not supported in low latency mode"` — even
though no language had been specified at all. Probing the validator showed that
`"en-US"` and `"english"` are both rejected as `is not a valid choice`; the
accepted value is exactly `"en"`. Two mocked-green config keys, one live 400.

**4. Status webhooks arrive out of order.** (`e551efa`)
The reducer appended status entries in arrival order. Live delivery is not
ordered: the run received `in_waiting_room` (timestamped 02:14:42) *after*
`in_call_not_recording` (02:14:45), so the UI displayed a stale "current" status.
The operator-visible consequence is the real bug — a bot sitting in the waiting
room appeared to be "connecting", so nobody knew to admit it. Statuses are now
inserted ordered by `updatedAt` (stable on ties, so equal timestamps keep arrival
order). Webhook delivery being at-least-once is well known; that it is also
*unordered* is easy to forget until a UI lies to you.

## Limitations

Deliberate scope choices for a demo, stated plainly.

- **State is in-memory and single-process.** `MeetingState` lives in a `Map` on
  `globalThis`. Restarting the server loses live state; nothing here scales past
  one process. The JSONL session logs are the durable artifact — a restarted
  server can replay one, but it will not resume an in-flight meeting.
- **Media URLs are pre-signed and expire.** `video_mixed` and `transcript`
  download URLs come from Recall's `media_shortcuts` and are time-limited. The
  post-call panel re-fetches them (every 10 s, capped at 30 attempts) and offers
  a manual refresh; a page left open for hours will need one.
- **The tunnel is a development mechanism.** Quick tunnels are unauthenticated
  public URLs onto localhost, and their hostnames rotate on restart. Nothing here
  is a deployment story.
- **Per-bot read routes are unauthenticated.** `GET /api/bots/:botId`, the SSE
  stream, and the transcript proxy have no auth, because the browser's
  `EventSource` cannot set an `Authorization` header. Mutating routes
  (`POST /api/bots`, `GET /api/bots` list, `POST /api/replay`) *are* bearer-gated,
  and live bot ids are unguessable UUIDs (replay ids are just `replay-1`,
  `replay-2`, …) — but those ids ride in URLs, so they appear in tunnel and
  access logs, and anyone holding one can read the full `MeetingState`,
  transcript included. A real deployment needs a session cookie and an
  authenticated stream (or a WebSocket, which can authenticate).
- **The real-time token rides in the query string.** Recall's
  `realtime_endpoints` configuration is URL-only — there is no header slot — so
  `?token=...` is the only place to put it, and it lands in the same logs. Rotate
  `REALTIME_WEBHOOK_TOKEN` and create a new bot if a tunnel URL has been shared.
- **Session logs hold real transcript PII on local disk.** `sessions/*.jsonl` is
  gitignored, never uploaded, and has no TTL — the operator disposes of it:

  ```bash
  ROOT="$(git rev-parse --show-toplevel)" && test -n "$ROOT" \
    && test -d "$ROOT/sessions" && rm -rf "$ROOT/sessions"
  ```

  This is irreversible and takes captured live sessions with it. Recording
  consent is the operator's responsibility; the bot appears in the participant
  list, but that is not consent.
- **The repository contains only synthetic data.** Captured live payloads
  (`fixtures/raw/captured.*`) and session logs are gitignored, and everything
  produced by the live run was deleted after it. `fixtures/demo-session.jsonl`
  and every fixture in `fixtures/raw/` are hand-authored with fictional
  speakers.
- **Concurrent partial transcripts collapse.** `MeetingState.partial` is a
  single last-writer-wins slot, so two people talking at once overwrite each
  other's interim text. Finals are unaffected.
- **No LLM, no persistence, no multi-user auth, no output media.** All four are
  out of scope by design; the first three have seams listed above.
