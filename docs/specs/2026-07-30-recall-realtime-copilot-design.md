# Design: Recall.ai Real-Time Meeting Copilot (DXE Interview Demo)

**Date:** 2026-07-30
**Status:** Awaiting approval
**Constraint:** 24-hour build window from test-account activation. Demoed live on a call.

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
- Live view (per bot):
  - Streaming transcript pane: finalized utterances, speaker names, timestamps.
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
- Tests: Vitest unit tests for the event reducer, keyword matcher, and Recall
  client (mocked HTTP).
- Docs: README (what/why/quickstart/architecture diagram/extension points),
  `.env.example`, `Docs/` folder for mistakes-and-fixes log per user standards.

**Out of scope (documented as extension points, not built)**
- LLM summaries/action items (seam: `onUtterance` hook + post-call transcript).
- Calendar auto-scheduling, multi-platform support beyond Meet (API supports
  them; noted in README).
- Persistence/DB, auth, multi-user. Demo is single-process, in-memory.
- Output Media / interactive avatars.

## 3. Architecture

Next.js 15 (App Router) + TypeScript, single repo. Tailwind for styling.

```
Browser (React dashboard)
   │  POST /api/bots            (create bot)
   │  GET  /api/bots/:id/events (SSE stream)
   ▼
Next.js server
   ├─ lib/recall/client.ts      typed Recall API client (create bot, get bot,
   │                            media shortcuts) — fetch, Zod-validated env
   ├─ lib/events/store.ts       in-memory session store: Map<botId, MeetingState>
   │                            + pub/sub event bus feeding SSE subscribers
   ├─ lib/events/reducer.ts     pure reducer: (MeetingState, RecallEvent) →
   │                            MeetingState  ← unit-test target
   ├─ lib/insights/keywords.ts  pure keyword matcher  ← unit-test target
   ├─ app/api/webhooks/recall/  receives Recall real-time events + status
   │                            webhooks; verifies signature; appends to JSONL
   │                            log; dispatches to store
   └─ app/api/replay/           streams a recorded JSONL session through the
                                same dispatch path
        ▲
        │  HTTPS webhooks (via ngrok in dev/demo)
   Recall.ai  ──── bot ────►  Google Meet
```

**Real-time flow:** Recall webhook → signature check → reducer updates
`MeetingState` → event bus → SSE push → React updates. One code path for live
and replay.

## 4. Recall API Surface Used

| Capability | Endpoint / mechanism |
|---|---|
| Send bot to meeting | `POST /api/v1/bot` with `meeting_url`, `recording_config` incl. real-time transcript + `realtime_endpoints` (webhook) |
| Live transcript | `transcript.data` real-time webhook events |
| Participant events | participant join/leave real-time events |
| Bot lifecycle | bot status-change webhooks (Svix-signed) |
| Recording + transcript retrieval | `GET /api/v1/bot/:id` → `media_shortcuts` (video/transcript URLs) |

Exact payload shapes, provider choice for transcription (Recall.ai streaming
vs. Meet captions), and region base URL are **verified against live docs in the
plan phase** — not assumed from memory.

## 5. Decisions (defaults chosen — flag if you disagree)

1. **SSE, not WebSocket, browser-side.** One-directional stream; SSE is simpler
   in Next.js route handlers and plenty for a demo.
2. **In-memory store, no DB.** Single-process demo; restart loses live state but
   JSONL logs persist sessions. Stated plainly in README.
3. **ngrok** for exposing the webhook endpoint in dev/demo.
4. **Transcription provider: Recall.ai's own streaming transcription** (keeps
   the demo all-Recall, no third-party transcription keys); fall back to Meet
   captions if the test account doesn't include it.
5. **Keyword list editable in the UI**, seeded with 3–4 defaults; no config file.
6. **Tailwind + minimal component styling** — presentable, not polished.
7. **Vitest** for tests; no E2E framework (manual E2E checklist in README).
8. **Security floor:** API key server-side only via validated env, webhook
   signature verification, no PII in logs beyond what the demo displays,
  `.env` gitignored, `.env.example` committed.

## 6. Error Handling

- Bot failure states (`fatal`, waiting-room rejection, recording denied) render
  in the status timeline with the Recall-provided sub-code and a human hint.
- Webhook handler: reject bad signatures (401), dedupe by event id, never throw
  to Recall (always 200 after validation to avoid retry storms; log failures).
- SSE reconnect with `Last-Event-ID` replay from the in-memory log.
- Recall client: typed errors, single retry on 5xx, no retry on 4xx.

## 7. Testing

- Reducer: table-driven tests over recorded event fixtures (join, utterances,
  leave, done).
- Keyword matcher: case-insensitivity, word boundaries, multi-keyword.
- Recall client: mocked fetch — auth header, error mapping.
- Manual E2E checklist in README (live Meet run + replay run).

## 8. Risks

| Risk | Mitigation |
|---|---|
| Live demo fails (ngrok, Meet, account limits) | Replay mode is a first-class feature, rehearsed before the call |
| Test account lacks Recall streaming transcription | Fallback to `meeting_captions`; abstraction keeps it a config change |
| 24h scope creep | Post-call analytics kept to per-speaker stats; keyword panel is the only "insight" feature |

## 9. Deliverable Shape

Public GitHub repo: `README.md` (hero: what/why + architecture diagram +
90-second quickstart + extension-points section), `docs/specs/` (this design),
`Docs/mistakes-and-fixes.md`, clean conventional commits.
