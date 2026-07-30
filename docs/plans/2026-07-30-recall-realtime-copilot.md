# Recall.ai Real-Time Meeting Copilot — Implementation Plan (rev 5 — APPROVED)

> **Approval:** council round 4 scored 86.6/100 with zero floor breaches and
> all remaining findings minor/mechanical; the owner directed acceptance at
> the >86 threshold ("go ahead and approve the plan if its above 86 percent",
> 2026-07-30). Rev 5 additionally applies every round-4 mechanical fix and
> the round-4 owner decision (captures local-only). This is an owner-directed
> acceptance, not a council PASS at the default ≥95 gate.

> **For executors:** execute with soltero-skills:lean-sdd (or
> superpowers:subagent-driven-development). The Task Dependency Table below is
> the scheduling and review-depth contract.
> Spec: `docs/specs/2026-07-30-recall-realtime-copilot-design.md`
> Reviews: `docs/plan-reviews/2026-07-30-recall-realtime-copilot-review.md` (rounds logged there)

**Goal:** A Next.js demo app where a user pastes a Google Meet URL, a Recall
bot joins, and a dashboard streams live transcript/participants/talk-time/
keyword flags/chat, then flips to post-call recording + rendered transcript —
with a replay mode that re-runs any recorded webhook session (bundled fixture
or a captured live session) through the identical pipeline.

**Architecture:** Recall webhooks (real-time events + Svix-signed status
events) land in Next.js route handlers, are normalized into `MeetingEvent`s,
appended to a per-bot in-memory log + JSONL file, and fanned out over SSE. A
pure reducer — shared by server (post-call snapshots) and browser (live view) —
folds events into `MeetingState`. Replay streams a JSONL session file through
the same dispatch path. UI mutations (create bot, start replay) run as Next.js
Server Actions calling lib functions directly, so the app token never reaches
the browser; token-gated REST equivalents exist for curl/extension use.

**Declared deviations/amendments to the spec (owner-approved in review rounds
1–3; Task 19 writes them into the spec file):**
1. Paths: spec §3's `lib/events/*`, `lib/insights/*` become
   `src/lib/meeting/*`, `src/lib/insights/*`, `src/lib/recall/*`,
   `src/lib/replay/*`.
2. Spec §2 out-of-scope item "auth" is amended: shared-secret bearer auth on
   mutating + list REST routes (no user accounts / multi-user).
3. Chat messages are added to the live view (spec §2/§4 amended): capture
   `participant_events.chat_message`, render as a `ChatFeed` section.
4. Partial-transcript display (`transcript.partial_data`) is an addition
   beyond spec §2/§4 (declared).
5. The bundled demo session is hand-authored — spec §2's "recorded session"
   AND spec §7's "recorded event fixtures" are amended: the six
   `fixtures/raw/*.json` envelopes and `fixtures/demo-session.jsonl` are
   hand-authored from published payload shapes; Task 18 adds real captures
   (local-only, gitignored) which supersede the guessed shapes via 18a/18c.
   Real captured sessions ARE replayable via `startReplay(sessionPath?)`,
   satisfying spec §5.2's "JSONL logs persist sessions".
6. `listBots()`/bot list (addition beyond spec §2/§3 — powers home-page
   navigation; declared, not spec'd).
7. Canonical docs directory is lowercase `docs/` (macOS case-insensitive FS;
   the mistakes log lives at `docs/mistakes-and-fixes.md`).
8. The private interview brief `DXE Technical Interview.pdf` is gitignored
   before the first commit and never enters git history.
9. Spec §3 ("verifies signature"), §5.8, and §6 ("reject bad signatures")
   are amended: only the Svix-signed status endpoint verifies a signature;
   the realtime endpoint authenticates with a shared query-string token
   because Recall's `realtime_endpoints` config is URL-only.
10. Spec §6's "dedupe by event id" applies to status events (by `svix-id`);
    realtime events carry no delivery id, so duplicates are dropped by the
    reducer via `Utterance.id`.
11. Spec §2's LLM extension seam "`onUtterance` hook" is realized as the
    reducer/`useMeeting` fold seam (documented as such in the README).
12. Spec §4's plan-phase shape verification is satisfied for the
    transcript/participant/status envelopes (docs fetched 2026-07-30) but
    deliberately deferred to Task 18 for two shapes — the chat-message text
    nesting and the post-call transcript download JSON — each carried as
    `(proposed — confirm)` with a named confirming task (18) and a
    conditional fix task (18a / 18c).
13. Live-capture PII (owner decision, round 4): raw captures
    `fixtures/raw/captured.*` are gitignored and never committed; when
    18a/18c fire, the committed fixture is a redacted synthetic copy
    preserving only the JSON structure.

**Tech stack / test runner:** Next.js 15 (App Router, `src/` dir), TypeScript
strict, Tailwind, Zod, `svix`, Vitest — `npx vitest run` (all) /
`npx vitest run <file>` (one file). Vitest `environment: "node"`; UI/hook/
component test files opt into jsdom via a `// @vitest-environment jsdom`
pragma. Unless a Verify line says otherwise, "all pass" means at least one
test per behavior-table row of that task.

## Global Constraints

- Env vars (validated with Zod in `src/lib/env.ts`, server-only):
  `RECALL_API_KEY` (required), `RECALL_REGION` (default `us-west-2`),
  `RECALL_WEBHOOK_SECRET` (Svix secret, `whsec_...`, required),
  `PUBLIC_WEBHOOK_URL` (ngrok https URL, required),
  `REALTIME_WEBHOOK_TOKEN` (random string, required),
  `APP_API_TOKEN` (random string, required).
- `.env.example` is committed and lists every var above as a bare `VAR=` key
  with a comment — never a value.
- Recall base URL: `https://${RECALL_REGION}.recall.ai/api/v1`.
- Recall auth header: `Authorization: ${RECALL_API_KEY}` (raw key, no prefix).
- API key never reaches the client bundle; media/transcript downloads are
  proxied or use pre-signed URLs fetched server-side.
- **Route auth:** `POST /api/bots`, `GET /api/bots` (list), and
  `POST /api/replay` require `Authorization: Bearer ${APP_API_TOKEN}`; all
  token comparisons (bearer and query-string) go through the shared
  `src/lib/auth.ts` helpers (Task 2) built on `crypto.timingSafeEqual` → 401
  otherwise. UI reads/mutations use Server Actions (token never in browser).
  Per-bot read routes (`GET /api/bots/:botId`, SSE, transcript proxy) are
  deliberately unauthenticated: the browser's `EventSource` cannot send an
  `Authorization` header, the list route is gated, and bot ids are
  unguessable — but bot ids DO ride in tunnel/access-log-visible URLs, and
  those routes return full `MeetingState` (real transcript PII). This
  exposure is named explicitly in README limitations, not just the realtime
  token.
- Realtime webhook token travels in the query string because Recall
  `realtime_endpoints` config is URL-only (amendment 9; it appears in
  tunnel/access logs — rotate the token and create a new bot if the tunnel URL
  is shared).
- Webhook handlers: 401 on bad signature/token; 400 only when the body is not
  valid JSON; a body that parses but the normalizer rejects (`null`) → 200,
  logged, skipped. After successful validation always 200 even if downstream
  handling fails (log it).
- Duplicate deliveries: status events dedupe by `svix-id` (in-memory Set) —
  duplicate → 200, no dispatch. Realtime events carry no delivery id — the
  reducer drops a transcript event whose `Utterance.id` already exists
  (amendment 10), so duplicates never inflate talk-time.
- Zod schemas for external payloads use `.passthrough()`; unknown event types
  are logged and skipped, never thrown.
- JSONL session logs: `sessions/<botId>.jsonl` (gitignored), one normalized
  `MeetingEvent` JSON per line. **PII handling:** logs are dev-only artifacts
  holding real meeting transcripts; never committed; no TTL — the operator
  disposes with the fail-closed sequence
  `ROOT="$(git rev-parse --show-toplevel)" && test -n "$ROOT" && test -d "$ROOT/sessions" && rm -rf "$ROOT/sessions"`
  after a demo (deletes every session log including any captured live
  session — irreversible, no backup; run only after the captured-replay
  checklist row has passed); recording consent is the operator's
  responsibility. Both statements appear in README limitations.
- Replay bot ids: `replay-<n>`, module-level monotonic counter starting at 1.
  At most 1 concurrent replay; a second start while one runs is refused with
  the in-flight replay's id. Replay logs go to `sessions/replay-<n>.jsonl`.
- Bundled demo fixture: `fixtures/demo-session.jsonl`.
- `.env`, `DXE Technical Interview.pdf`, and `fixtures/raw/captured.*`
  gitignored (amendment 13).
- All timestamps in `MeetingState` are seconds relative to recording start
  (Recall `relative` timestamps) except status events (ISO-8601 strings).
- Conventional commits.

## Task Dependency Table

| Task | Files touched | Depends on | Risk tier |
|------|---------------|------------|-----------|
| 0. Repo hygiene | `.gitignore` (create), hygiene commit | — | judgment |
| 1. Scaffold | create-next-app output (`package.json`, `tsconfig.json`, `next.config.ts`, `src/app/*` incl. `src/app/layout.tsx`), `README.md` (stub), `docs/mistakes-and-fixes.md` (stub) | 0 | judgment |
| 1b. Test harness | `vitest.config.ts`, `package.json` (dev deps + scripts), `src/lib/smoke.test.ts` | 1 | standard |
| 2. Env + auth module | `src/lib/env.ts`, `src/lib/env.test.ts`, `src/lib/auth.ts`, `src/lib/auth.test.ts`, `.env.example`; delete `src/lib/smoke.test.ts` | 1b | standard |
| 3. Event schemas + normalizer | `src/lib/recall/events.ts`, `src/lib/recall/events.test.ts`, `fixtures/raw/*.json` (6 files) | 1b | standard |
| 4. Meeting reducer | `src/lib/meeting/types.ts`, `src/lib/meeting/reducer.ts`, `src/lib/meeting/reducer.test.ts` | 3 | standard |
| 5. Keyword matcher | `src/lib/insights/keywords.ts`, `src/lib/insights/keywords.test.ts` | 1b | standard |
| 6. Recall API client | `src/lib/recall/client.ts`, `src/lib/recall/client.test.ts` | 2 | standard |
| 7. Session log | `src/lib/meeting/session-log.ts`, `src/lib/meeting/session-log.test.ts` | 3 | standard |
| 8. Event store | `src/lib/meeting/store.ts`, `src/lib/meeting/store.test.ts` | 4, 7 | judgment |
| 9. Demo fixture | `fixtures/demo-session.jsonl`, `src/lib/meeting/fixture.test.ts` | 3, 4, 5, 7 | standard |
| 10. Webhook ingest routes | `src/app/api/webhooks/recall/realtime/route.ts`, `src/app/api/webhooks/recall/status/route.ts`, `src/app/api/webhooks/routes.test.ts` | 2, 3, 8 | judgment |
| 11a. Bot create/list routes | `src/app/api/bots/route.ts`, `src/app/api/bots/route.test.ts` | 2, 6, 8 | judgment |
| 11b. Per-bot read routes | `src/app/api/bots/[botId]/route.ts`, `src/app/api/bots/[botId]/route.test.ts`, `src/app/api/bots/[botId]/transcript/route.ts` | 2, 6, 8 | judgment |
| 12. SSE stream route | `src/app/api/bots/[botId]/events/route.ts`, `src/app/api/bots/[botId]/events/route.test.ts` | 8 | judgment |
| 13. Replay engine + route | `src/lib/replay/engine.ts`, `src/lib/replay/engine.test.ts`, `src/app/api/replay/route.ts`, `src/app/api/replay/route.test.ts` | 2, 8, 9 | standard |
| 14. Meeting hook + live page | `src/lib/meeting/use-meeting.ts`, `src/lib/meeting/use-meeting.test.ts`, `src/app/bots/[botId]/page.tsx`, `src/components/TranscriptPane.tsx`, `src/components/TranscriptPane.test.tsx` | 4, 5, 12, 13 | judgment |
| 15. Home page + server actions | `src/app/page.tsx`, `src/app/page.test.tsx`, `src/app/actions.ts`, `src/app/actions.test.ts` | 6, 8, 13, 14 | standard |
| 16a. Passive panes | `src/components/TalkTimeMeter.tsx`, `src/components/TalkTimeMeter.test.tsx`, `src/components/ParticipantTimeline.tsx`, `src/components/ParticipantTimeline.test.tsx`, `src/components/ChatFeed.tsx`, `src/components/ChatFeed.test.tsx`, `src/app/bots/[botId]/page.tsx` (modify) | 4, 14 | standard |
| 16b. Keyword panel | `src/components/KeywordPanel.tsx`, `src/components/KeywordPanel.test.tsx`, `src/app/bots/[botId]/page.tsx` (modify) | 5, 16a | standard |
| 17. Post-call + status panels | `src/components/StatusTimeline.tsx`, `src/components/StatusTimeline.test.tsx`, `src/components/PostCallPanel.tsx`, `src/components/PostCallPanel.test.tsx`, `src/app/bots/[botId]/page.tsx` (modify) | 11b, 16b | standard |
| 18. Live smoke (capture + validation only) | `fixtures/raw/captured.*` (gitignored, add-only), `docs/mistakes-and-fixes.md` | 10, 11a, 11b, 12–17 | judgment |
| 18a. Chat-nesting fix (conditional) | `fixtures/raw/participant_events.chat_message.json`, `src/lib/recall/events.ts`, `src/lib/recall/events.test.ts` | 18 | standard |
| 18b. Provider swap (conditional) | `src/lib/recall/client.ts`, `src/lib/recall/client.test.ts` | 18 | standard |
| 18c. Transcript-renderer fix (conditional) | `src/components/PostCallPanel.tsx`, `src/components/PostCallPanel.test.tsx` | 18 | standard |
| 19. README + docs + spec amendments | `README.md`, `docs/mistakes-and-fixes.md`, `.env.example` (comments), `docs/specs/2026-07-30-recall-realtime-copilot-design.md` | 1–18c | standard |
| 20. Publish public repo | git remote + push only | 19 | judgment |

Concurrency: after 1b, Tasks 2/3/5 are disjoint and may run concurrently; 4
and 7 follow 3; 6 follows 2; 8 follows 4 and 7; 9 follows 3, 4, 5 and 7 (it
consumes `readSession` and `matchKeywords`). Tasks 10/11a/11b/12/13 all
depend on 8 (13 also on 9 and 2), touch disjoint files, and may run
concurrently — their token checks all consume Task 2's `src/lib/auth.ts`, so
none invents its own comparison. Tasks 14 → 16a → 16b → 17 are serialized:
each modifies `src/app/bots/[botId]/page.tsx` (single-writer rule). Task 15
depends on 14 and touches files disjoint from 16a/16b/17, so it may run
concurrently with that serialized chain. Task 18 needs a live Recall account
+ ngrok session; 18a/18b/18c run only if their trigger row in Task 18's
checklist fired, and touch disjoint files. No other writer runs concurrently
with 18a–18c on their listed files.

## Done Criteria

The plan is complete when every non-conditional task's Verify block has been
executed and passed on the final tree — plus any of Tasks 18a/18b/18c whose
Task 18 trigger row fired: `npx vitest run` all green, `npm run build` clean,
`npm run lint` clean, the Task 18 live-smoke checklist and Task 19 replay
checklist signed off (or, if the owner descoped the live path, a dated
descope note in `docs/mistakes-and-fixes.md` and `sessions/` empty on disk),
the Task 20 publication gates green, and the public repo URL fetches
anonymously.

---

## Task 0: Repo Hygiene

**Spec:** §5.8 (security floor), §9 (deliverable shape); amendments 7, 8, 13.

**This task writes into a non-empty repo root — blast radius stated:**
1. FIRST create `.gitignore` with `DXE Technical Interview.pdf`, `.env`,
   `sessions/`, `fixtures/raw/captured.*` — before any commit.
2. Run `git status --porcelain` and list every untracked path; confirm each
   is intended for a future PUBLIC repo (expected: `docs/**` and `.gitignore`
   only — anything else unexpected → stop and surface). Then
   `git add -A && git commit -m "chore: add design docs and plan"`; verify
   with `git ls-files` that the PDF is absent.
3. Record the HEAD sha. Rollback for later tasks = `git reset --hard <sha>`
   (never `git clean -fd`, which would delete the untracked PDF).

**Files:**
- Create: `.gitignore` (entries above)

**Interfaces:** none produced.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| audit | `git status --porcelain` before commit | only intended paths listed |
| commit | hygiene commit made | `git ls-files | grep -i "DXE"` → empty; `test -f "DXE Technical Interview.pdf"` → still on disk |

**Verify:** `git check-ignore -v .env sessions/ "DXE Technical Interview.pdf" fixtures/raw/captured.x`
→ prints a rule for all four (non-zero exit = task fails);
`git ls-files | grep -i "DXE"` → empty.
**Commit:** `chore: add design docs and plan` (the hygiene commit above).

---

## Task 1: Scaffold

**Spec:** §3 (tech stack); amendment 7.

**Precondition:** Task 0's `.gitignore` exists. `create-next-app` may
create/overwrite: `README.md`, `.gitignore`, `package.json`,
`tsconfig.json`. After scaffold, re-verify Task 0's four `.gitignore`
entries survived.

**Files:**
- Create: via `npx create-next-app@latest . --typescript --tailwind --eslint
  --app --src-dir --no-import-alias --use-npm`; then `npm i zod svix`;
  `docs/mistakes-and-fixes.md` (stub), `README.md` (stub: title +
  one-paragraph description + "docs completed in Task 19" note)
- Modify: `src/app/layout.tsx` — exports
  `metadata = { title: "Recall Meeting Copilot" }`; body wraps children in a
  `max-w-5xl` container with a single header link to `/` (nothing else);
  `.gitignore` (restore Task 0 entries if the generator clobbered them)

**Interfaces:** none produced.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| scaffold | commands above | `npm run build` clean on the fresh app |
| ignore rules | after scaffold | all four Task 0 entries still ignored |

**Verify:** `npm run build` succeeds;
`git check-ignore -v .env sessions/ "DXE Technical Interview.pdf" fixtures/raw/captured.x`
→ rule printed for all four; `git status --porcelain docs/` → empty.
**Commit:** `chore: scaffold Next.js app`

---

## Task 1b: Test Harness

**Spec:** §7 (testing).

**Files:**
- Create: `vitest.config.ts` (`environment: "node"`; jsdom via per-file
  pragma; `@vitejs/plugin-react`), `src/lib/smoke.test.ts` (trivial passing
  spec; deleted by Task 2)
- Modify: `package.json` — `npm i -D vitest @vitejs/plugin-react jsdom
  @testing-library/react`; scripts `"test": "vitest run"`,
  `"test:watch": "vitest"`

**Interfaces:** none produced (harness only).

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| runner works | `src/lib/smoke.test.ts` | `npx vitest run` executes it green |

**Verify:** `npx vitest run` → runs and reports ≥1 passing test; `npm run
build` still clean.
**Commit:** `chore: add vitest test harness`

---

## Task 2: Env + Auth Module

**Spec:** §5.8 (validated env, key server-side only); amendment 2 (shared
auth helpers).

**Files:**
- Create: `src/lib/env.ts`, `src/lib/env.test.ts`, `src/lib/auth.ts`,
  `src/lib/auth.test.ts`, `.env.example` (every Global Constraints var as
  bare `VAR=` with comment — no values)
- Delete: `src/lib/smoke.test.ts` (Task 1b's placeholder)

**Interfaces:**
- Produces:
  - `getEnv(): Env` — parses `process.env` with Zod per Global Constraints,
    throws with a readable message listing missing vars; memoized after first
    success. `Env` = `{ recallApiKey: string; recallRegion: string;
    recallWebhookSecret: string; publicWebhookUrl: string;
    realtimeWebhookToken: string; appApiToken: string }`.
  - `requireBearer(req: Request, expected: string): boolean` — true iff the
    `Authorization` header is `Bearer <token>` with `<token>` equal to
    `expected` via `crypto.timingSafeEqual` (length-mismatch safe).
  - `requireQueryToken(url: string | URL, expected: string): boolean` — same
    comparison for the `token` query parameter.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| all vars set | valid env | typed object; `RECALL_REGION` unset → `us-west-2` |
| missing var | no `RECALL_API_KEY` | throw names `RECALL_API_KEY` |
| bearer ok | header `Bearer abc`, expected `abc` | true |
| bearer bad | wrong/absent header, or length mismatch | false, no throw |
| query ok/bad | `?token=abc` vs expected | true / false symmetric to bearer rows |

**Verify:** `npx vitest run src/lib/env.test.ts src/lib/auth.test.ts` → all
pass (≥1 test per behavior row, 5 rows).
**Commit:** `feat(core): add zod-validated env and timing-safe auth helpers`

---

## Task 3: Recall Event Schemas + Normalizer

**Spec:** §4 (real-time and status webhook events), §6 (unknown events
skipped, never thrown); amendments 3 (chat) and 4 (partials).

**Files:**
- Create: `src/lib/recall/events.ts`, `src/lib/recall/events.test.ts`, and
  exactly these fixtures (hand-authored from the shapes below):
  `fixtures/raw/transcript.data.json`,
  `fixtures/raw/transcript.partial_data.json`,
  `fixtures/raw/participant_events.join.json`,
  `fixtures/raw/participant_events.leave.json`,
  `fixtures/raw/participant_events.chat_message.json`,
  `fixtures/raw/bot.in_call_recording.json`

**Interfaces:**
- Produces:
  - `type MeetingEvent =`
    - `{ kind: "status"; botId: string; code: string; subCode: string | null; updatedAt: string }`
    - `{ kind: "transcript"; botId: string; final: boolean; participant: Participant; words: Word[] }`
    - `{ kind: "participant"; botId: string; action: "join" | "leave" | "chat"; participant: Participant; relativeTs: number; message: string | null }`
  - `type Participant = { id: number; name: string | null; isHost: boolean | null }`
  - `type Word = { text: string; start: number; end: number | null }`
  - `normalizeRealtimeEvent(body: unknown): MeetingEvent | null` — `null` for
    unknown/unsupported event types.
  - `normalizeStatusEvent(body: unknown): MeetingEvent | null` — `null` for
    non-`bot.*` events.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| final transcript | `fixtures/raw/transcript.data.json` | `kind:"transcript"`, `final:true`, words mapped with `start_timestamp.relative`→`start` |
| partial transcript | `fixtures/raw/transcript.partial_data.json` | same, `final:false` *(amendment 4)* |
| join | `fixtures/raw/participant_events.join.json` | `kind:"participant"`, `action:"join"`, `relativeTs` from `timestamp.relative` |
| leave | `fixtures/raw/participant_events.leave.json` | `action:"leave"` |
| chat | `fixtures/raw/participant_events.chat_message.json` | `action:"chat"`, `message` populated *(amendment 3)* |
| status | `fixtures/raw/bot.in_call_recording.json` | `kind:"status"`, `code:"in_call_recording"` (event name minus `bot.` prefix), `subCode:null` |
| unknown event | `{"event":"audio_mixed_raw.data", ...}` | `null`, no throw |
| garbage | `{"foo":1}` | `null`, no throw |

**Exact values (from docs.recall.ai, fetched 2026-07-30):**

Real-time event body:
```json
{ "event": "transcript.data",
  "data": {
    "data": { "words": [{ "text": "...", "start_timestamp": {"relative": 1.2},
                          "end_timestamp": {"relative": 1.9} }],
              "participant": { "id": 100, "name": "Ada", "is_host": true,
                               "platform": null, "extra_data": {}, "email": null } },
    "realtime_endpoint": {"id": "..."}, "transcript": {"id": "..."},
    "recording": {"id": "..."}, "bot": {"id": "...", "metadata": {}} } }
```
Participant events carry `data.data.participant` (same shape) plus
`data.data.timestamp: { absolute: string, relative: number }`. Chat message
text nesting `data.data.data.text` is **(proposed — confirm)**: the fixture is
hand-authored from this guess and this suite cannot detect a wrong nesting on
its own; Task 18 captures a real chat payload and Task 18a (if triggered)
updates the fixture AND the accessor together, then re-runs this suite (that
checkpoint is the authoritative verification).

Status event body:
```json
{ "event": "bot.in_call_recording",
  "data": { "data": { "code": "in_call_recording", "sub_code": null,
                      "updated_at": "2026-07-30T12:00:00Z" },
            "bot": { "id": "...", "metadata": {} } } }
```
Status event names: `bot.joining_call`, `bot.in_waiting_room`,
`bot.in_call_not_recording`, `bot.recording_permission_allowed`,
`bot.recording_permission_denied`, `bot.in_call_recording`, `bot.call_ended`,
`bot.done`, `bot.fatal`.

**Verify:** `npx vitest run src/lib/recall/events.test.ts` → all pass (≥1
test per behavior row, 8 rows).
**Commit:** `feat(recall): add real-time and status event schemas + normalizer`

---

## Task 4: Meeting Reducer

**Spec:** §3 (pure reducer shared server/browser), §2 (talk-time, participant
timeline, transcript; chat per amendment 3); amendment 10 (reducer-level
dedupe).

**Files:**
- Create: `src/lib/meeting/types.ts`, `src/lib/meeting/reducer.ts`,
  `src/lib/meeting/reducer.test.ts`

**Interfaces:**
- Consumes: `MeetingEvent`, `Participant`, `Word` from
  `src/lib/recall/events.ts` (Task 3, verbatim).
- Produces:
  - `type Utterance = { id: string; participant: Participant; text: string; start: number; end: number }` —
    `text` = words joined with single spaces; `id` =
    `"${participant.id}-${start}"`; `end = lastWord.end ?? lastWord.start`.
  - `type ParticipantActivity = { participant: Participant; events: { action: "join" | "leave"; relativeTs: number }[] }`
  - `type ChatMessage = { participant: Participant; message: string; relativeTs: number }`
  - `type StatusEntry = { code: string; subCode: string | null; updatedAt: string }`
  - `type MeetingState = { botId: string | null; statuses: StatusEntry[]; utterances: Utterance[]; partial: { participant: Participant; text: string } | null; participants: ParticipantActivity[]; chat: ChatMessage[]; talkTimeSeconds: Record<number, number>; ended: boolean }` —
    `partial` is a single last-writer-wins slot; concurrent-speaker partials
    are an accepted demo limitation (declared deferral).
  - `const initialState: MeetingState`
  - `reduce(state: MeetingState, event: MeetingEvent): MeetingState` — pure,
    no mutation of inputs.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| final utterance | transcript event, final | appended to `utterances`; `partial` cleared; talk time for that participant id += `end − start` of the utterance |
| duplicate utterance | same final utterance delivered twice | second delivery dropped: `utterances` and `talkTimeSeconds` unchanged (amendment 10) |
| partial utterance | transcript, final:false | `partial` set (last-writer-wins); `utterances`/talk time unchanged |
| word with null end | last word `end:null` | `Utterance.end = lastWord.start`; duration accordingly |
| join | participant join | activity appended under that participant id; same id joining twice appends second event, no duplicate participant entry |
| leave | participant leave | `action:"leave"` appended |
| chat | participant chat | appended to `chat` |
| status | status event | appended to `statuses`; `botId` set if null |
| ended | status `code` in {`done`,`fatal`,`call_ended`} | `ended:true` |
| purity | any event | input state object unmodified (assert with frozen state) |

**Verify:** `npx vitest run src/lib/meeting/reducer.test.ts` → all pass (≥1
test per behavior row, 10 rows).
**Commit:** `feat(meeting): add pure MeetingState reducer`

---

## Task 5: Keyword Matcher

**Spec:** §2 (keyword flags: user-configurable list, pure string/regex
matching — no LLM).

**Files:**
- Create: `src/lib/insights/keywords.ts`, `src/lib/insights/keywords.test.ts`

**Interfaces:**
- Produces:
  - `matchKeywords(text: string, keywords: string[]): string[]` — subset of
    `keywords` present in `text`; case-insensitive; whole-word/phrase match on
    word boundaries; keywords treated as literals (regex metacharacters
    escaped).
  - `DEFAULT_KEYWORDS: string[]` = `["action item", "follow up", "pricing", "blocker"]`

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| phrase hit | `"One Action Item for you"`, defaults | `["action item"]` |
| boundary | `"blockers ahead"` vs keyword `"blocker"` | `[]` — but `"a blocker."` → `["blocker"]` |
| multiple | text with two keywords | both, in `keywords` array order |
| metacharacter | keyword `"q4 (budget)"`, text `"our q4 (budget) plan"` | matched literally, no regex error |
| empty | empty keyword list or blank keyword entries | `[]`; blanks ignored |

**Verify:** `npx vitest run src/lib/insights/keywords.test.ts` → all pass (≥1
test per behavior row, 5 rows).
**Commit:** `feat(insights): add pure keyword matcher`

---

## Task 6: Recall API Client

**Spec:** §4 (Create Bot, Retrieve Bot, media shortcuts), §6 (typed errors,
single retry on 5xx, none on 4xx); amendment 3 (chat event subscribed).

**Files:**
- Create: `src/lib/recall/client.ts`, `src/lib/recall/client.test.ts`

**Interfaces:**
- Consumes: `getEnv()` (Task 2).
- Produces:
  - `createBot(meetingUrl: string): Promise<{ id: string }>`
  - `getBot(botId: string): Promise<BotDetails>` where `type BotDetails = { id: string; videoUrl: string | null; transcriptUrl: string | null; raw: unknown }`
  - `class RecallApiError extends Error { status: number; body: string }`
  - `const TRANSCRIPT_PROVIDER` (the provider object below, exported so Task
    18b can swap it in one place)

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| create bot | valid meeting URL | POST `${base}/bot/` with exact body below, auth header per Global Constraints; returns `{id}` |
| get bot | bot id | GET `${base}/bot/${id}/`; `videoUrl` = `recordings[0].media_shortcuts.video_mixed.data.download_url` else null; `transcriptUrl` = `recordings[0].media_shortcuts.transcript.data.download_url` else null; missing `recordings` → both null, no throw |
| 4xx | Recall returns 401 | throws `RecallApiError` (status, body), no retry |
| 5xx | Recall returns 502 then 200 | one retry, then success |
| 5xx twice | 502, 502 | throws `RecallApiError` |

**Exact values:** Create Bot request body:
```json
{ "meeting_url": "<input>",
  "bot_name": "Recall Copilot Demo",
  "recording_config": {
    "transcript": { "provider": { "recallai_streaming": {} } },
    "realtime_endpoints": [ {
      "type": "webhook",
      "url": "${PUBLIC_WEBHOOK_URL}/api/webhooks/recall/realtime?token=${REALTIME_WEBHOOK_TOKEN}",
      "events": ["transcript.data", "transcript.partial_data",
                 "participant_events.join", "participant_events.leave",
                 "participant_events.chat_message"] } ] } }
```
The provider assertion in `client.test.ts` references `TRANSCRIPT_PROVIDER`
(not a literal), so Task 18b's swap changes one constant and zero test
expectations.

**Verify:** `npx vitest run src/lib/recall/client.test.ts` (mocked `fetch`) →
all pass (≥1 test per behavior row, 5 rows). Live-path verification is
Task 18.
**Commit:** `feat(recall): add typed Recall API client`

---

## Task 7: Session Log

**Spec:** §2 (JSONL session log per bot; replay from log), §6 (log write
errors never thrown).

**Files:**
- Create: `src/lib/meeting/session-log.ts`, `src/lib/meeting/session-log.test.ts`

**Interfaces:**
- Consumes: `MeetingEvent` (Task 3).
- Produces:
  - `appendEvent(botId: string, event: MeetingEvent): Promise<void>` — appends
    one JSON line to `sessions/<botId>.jsonl`, creating the dir/file; errors
    are caught and logged, never thrown.
  - `readSession(filePath: string): Promise<MeetingEvent[]>` — parses JSONL;
    skips unparseable lines with a warning.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| jsonl roundtrip | append N events, `readSession` the file | same N events, deep-equal |
| bad jsonl line | file with one garbage line among valid | valid events returned, garbage skipped |
| unwritable dir | append with sessions dir unwritable | resolves (no throw), error logged |

**Verify:** `npx vitest run src/lib/meeting/session-log.test.ts` → all pass
(≥1 test per behavior row, 3 rows; temp dir).
**Commit:** `feat(meeting): add JSONL session log`

---

## Task 8: Event Store

**Spec:** §3 (in-memory session store + pub/sub feeding SSE).

**Files:**
- Create: `src/lib/meeting/store.ts`, `src/lib/meeting/store.test.ts`

**Interfaces:**
- Consumes: `MeetingEvent` (Task 3); `reduce`, `initialState`, `MeetingState`
  (Task 4); `appendEvent` (Task 7).
- Produces (singleton stashed at
  `globalThis.__recallMeetingStore__: Map<string, { events: MeetingEvent[]; state: MeetingState; subscribers: Set<(event: MeetingEvent, index: number) => void> }>`
  — survives route-handler invocations; Next.js dev/prod single process; the
  key is a shared contract consumed indirectly by Tasks 10–13 and 15):
  - `dispatch(botId: string, event: MeetingEvent): void`
  - `getState(botId: string): MeetingState | null`
  - `getEvents(botId: string, fromIndex?: number): MeetingEvent[]`
  - `subscribe(botId: string, fn: (event: MeetingEvent, index: number) => void): () => void`
  - `subscriberCount(botId: string): number`
  - `listBots(): { botId: string; ended: boolean; eventCount: number }[]`
    (amendment 6)

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| dispatch | event for new botId | state created from `initialState`; subscribers called with (event, 0) |
| ordering | 3 dispatches | `getEvents` in order; `fromIndex:2` returns only the third |
| unsubscribe | after unsubscribe() | fn no longer called; `subscriberCount` decrements |
| count | subscribe twice, unsubscribe once | `subscriberCount(botId) === 1` |
| isolation | two botIds | states independent |
| log integration | dispatch | `appendEvent` called with (botId, event) (spy) |

**Verify:** `npx vitest run src/lib/meeting/store.test.ts` → all pass (≥1
test per behavior row, 6 rows).
**Commit:** `feat(meeting): add in-memory event store with pub/sub`

---

## Task 9: Demo Fixture

**Spec:** §2 (replay mode; bundled session per amendment 5 — hand-authored,
single deterministic path).

**Files:**
- Create: `fixtures/demo-session.jsonl`, `src/lib/meeting/fixture.test.ts`

**Interfaces:** none produced beyond the fixture file. Hand-authored as
normalized `MeetingEvent` lines built from Task 3's types — not captured from
a live run.

**Behavior — required fixture contents (asserted by `fixture.test.ts` via
`readSession` + `reduce` + `matchKeywords`):**

| Case | Input / state | Expected |
|------|---------------|----------|
| parses | `readSession("fixtures/demo-session.jsonl")` | 35–50 events, zero skipped lines |
| reduces | fold all events | no throw; final state `ended:true` |
| speakers | final state | exactly 3 participants; ≥2 with `talkTimeSeconds > 0` |
| keywords | utterances vs `DEFAULT_KEYWORDS` | ≥2 distinct default keywords hit |
| partial→final | event sequence | ≥1 `final:false` transcript immediately followed by its `final:true` version |
| chat | final state | ≥1 chat message |
| leave | final state | ≥1 leave event |
| statuses | status codes in order | `joining_call` → `in_call_recording` → `call_ended` → `done` |

**Verify:** `npx vitest run src/lib/meeting/fixture.test.ts` → all pass (≥1
test per behavior row, 8 rows).
**Commit:** `feat(fixtures): add hand-authored demo session fixture`

---

## Task 10: Webhook Ingest Routes

**Spec:** §3 (webhook receiver), §6 (verification, dedupe, 200 policy);
amendments 9, 10.

**Files:**
- Create: `src/app/api/webhooks/recall/realtime/route.ts`,
  `src/app/api/webhooks/recall/status/route.ts`,
  `src/app/api/webhooks/routes.test.ts`

**Interfaces:**
- Consumes: `normalizeRealtimeEvent`, `normalizeStatusEvent` (Task 3);
  `dispatch` (Task 8); `getEnv`, `requireQueryToken` (Task 2); `svix`
  `Webhook.verify`.
- Produces (HTTP contract):
  - `POST /api/webhooks/recall/realtime?token=...` —
    `requireQueryToken(url, env.realtimeWebhookToken)` else 401; body not
    valid JSON → 400; normalized event dispatched keyed by payload bot id →
    200 `{"ok":true}`; normalizer `null` → 200, logged, skipped. When env
    `DEBUG_RAW_WEBHOOK=1`, the raw body JSON is logged to stderr as one line
    prefixed `RAW_WEBHOOK ` (Task 18's capture mechanism).
  - `POST /api/webhooks/recall/status` — Svix signature verified
    (`svix-id`/`svix-timestamp`/`svix-signature`, `RECALL_WEBHOOK_SECRET`)
    else 401; dedupe by `svix-id` (in-memory Set) — duplicate → 200, no
    dispatch; otherwise same dispatch/200 policy.

**Behavior (each row a test in `webhooks/routes.test.ts`, invoking the
exported handlers with constructed `Request`s):**

| Case | Input / state | Expected |
|------|---------------|----------|
| bad token | realtime, wrong `?token` | 401, no dispatch |
| good realtime | good token + `fixtures/raw/transcript.data.json` body | 200; `getState(botId)` shows 1 utterance |
| invalid JSON | good token, body `"{"` | 400 |
| unknown type | good token, `{"event":"audio_mixed_raw.data"}` + valid envelope | 200, no dispatch |
| bad signature | status, wrong Svix headers | 401, no dispatch |
| good status | valid Svix-signed `bot.in_call_recording` fixture body | 200; state statuses contains `in_call_recording` |
| duplicate svix-id | same signed request twice | second → 200, state unchanged |

**Verify:** `npx vitest run src/app/api/webhooks/routes.test.ts` → all pass
(≥1 test per behavior row, 7 rows).
**Commit:** `feat(api): add realtime and status webhook ingest routes`

---

## Task 11a: Bot Create/List Routes

**Spec:** §2 (create/join), §6 (error mapping); amendment 2 (route auth).

**Files:**
- Create: `src/app/api/bots/route.ts`, `src/app/api/bots/route.test.ts`

**Interfaces:**
- Consumes: `createBot`, `RecallApiError` (Task 6); `listBots` (Task 8);
  `getEnv`, `requireBearer` (Task 2).
- Produces (HTTP contract):
  - `POST /api/bots` — `requireBearer(req, env.appApiToken)` else 401; body
    `{"meetingUrl": string}` → 201 `{"botId": string}`; 400 if missing/not a
    URL; `RecallApiError` → 502 `{"error": string}`.
  - `GET /api/bots` — `requireBearer` else 401 → 200
    `{"bots": [{"botId","ended","eventCount"}]}`.

**Behavior (tests in `bots/route.test.ts`, Recall client mocked):**

| Case | Input / state | Expected |
|------|---------------|----------|
| no auth create | POST without header | 401 |
| no auth list | GET /api/bots without header | 401 |
| create | valid token + meetingUrl | 201 `{botId}`; `createBot` called |
| bad body | valid token, no meetingUrl | 400 |
| recall down | `createBot` throws RecallApiError | 502 with error message |
| list | valid token, 2 bots in store | 200, both rows |

**Verify:** `npx vitest run src/app/api/bots/route.test.ts` → all pass (≥1
test per behavior row, 6 rows).
**Commit:** `feat(api): add token-gated bot create and list routes`

---

## Task 11b: Per-Bot Read Routes

**Spec:** §2 (post-call view: recording + full transcript fetch), §4
(retrieval), §6 (error mapping); Global Constraints (deliberately
unauthenticated read surface).

**Files:**
- Create: `src/app/api/bots/[botId]/route.ts`,
  `src/app/api/bots/[botId]/route.test.ts`,
  `src/app/api/bots/[botId]/transcript/route.ts`

**Interfaces:**
- Consumes: `getBot`, `RecallApiError` (Task 6); `getState` (Task 8).
- Produces (HTTP contract, consumed by Tasks 14–17):
  - `GET /api/bots/:botId` → 200 `{"state": MeetingState, "media": {"videoUrl": string|null, "transcriptUrl": string|null}}`; 404 unknown botId.
    Media branch: ids with prefix `replay-` never call `getBot` and return
    null media; real ids call `getBot` only when `state.ended`;
    `RecallApiError` here → 200 with null media + logged warning.
  - `GET /api/bots/:botId/transcript` → fetches `transcriptUrl` server-side
    and returns its JSON body with 200; 404 if unknown botId or transcript
    unavailable; `replay-` ids → 404.

**Behavior (tests in `bots/[botId]/route.test.ts`, Recall client mocked):**

| Case | Input / state | Expected |
|------|---------------|----------|
| unknown bot | GET /api/bots/nope | 404 |
| live not ended | state exists, not ended | media both null, `getBot` NOT called |
| ended | state ended, mocked `getBot` URLs | media URLs populated |
| replay id | GET /api/bots/replay-1 (ended) | null media, `getBot` NOT called |
| media error | `getBot` throws | 200, null media |
| transcript proxy | ended bot, mocked transcript JSON | 200, body = transcript JSON |
| transcript missing | `transcriptUrl` null | 404 |

**Exact values:** post-call transcript download JSON is an array of utterance
objects `[{ "participant": {...}, "words": [{ "text", "start_timestamp": {"relative"}, "end_timestamp": {"relative"} }] }]`
**(proposed — confirm in Task 18 against a real download; the Task 17
renderer must tolerate unknown extra fields — amendment 12)**.

**Verify:** `npx vitest run "src/app/api/bots/[botId]/route.test.ts"` → all
pass (≥1 test per behavior row, 7 rows).
**Commit:** `feat(api): add per-bot state and transcript proxy routes`

---

## Task 12: SSE Stream Route

**Spec:** §3 (SSE fan-out), §6 (SSE reconnect with Last-Event-ID replay).

**Files:**
- Create: `src/app/api/bots/[botId]/events/route.ts`,
  `src/app/api/bots/[botId]/events/route.test.ts`

**Interfaces:**
- Consumes: `getEvents`, `subscribe`, `subscriberCount` (Task 8).
- Produces: `GET /api/bots/:botId/events` → `text/event-stream`; on connect
  replays existing events from (`Last-Event-ID` + 1) or 0, then live events;
  each message `id: <index>` + `data: <MeetingEvent JSON>`; heartbeat comment
  `:hb` every `HEARTBEAT_MS`; unsubscribes and clears the interval on client
  disconnect. Unknown botId: opens an empty stream (events may arrive later) —
  not 404. Also exports `const HEARTBEAT_MS = 15_000` and
  `startHeartbeat(controller: ReadableStreamDefaultController, ms?: number): () => void`
  (returns the clearInterval disposer) so the heartbeat is testable without
  the full route.

**Behavior (tests construct the handler, read the stream with a deadline):**

| Case | Input / state | Expected |
|------|---------------|----------|
| replay on connect | 3 events pre-dispatched | first 3 messages have ids 0,1,2 and matching JSON |
| resume | `Last-Event-ID: 1` | replay starts at id 2 |
| live push | dispatch after connect | new message arrives with next index |
| disconnect | abort the request | `subscriberCount(botId)` returns to its pre-connect value |
| heartbeat | `HEARTBEAT_MS === 15000`; `startHeartbeat` + fake timers | one `:hb` written after advancing 15s; returned disposer clears the interval |

**Verify:** `npx vitest run "src/app/api/bots/[botId]/events/route.test.ts"` →
all pass (≥1 test per behavior row, 5 rows).
**Commit:** `feat(api): add SSE event stream route with resume support`

---

## Task 13: Replay Engine + Route

**Spec:** §2 (replay through the identical pipeline; amendment 5); route auth
+ replay constraints per Global Constraints.

**Files:**
- Create: `src/lib/replay/engine.ts`, `src/lib/replay/engine.test.ts`,
  `src/app/api/replay/route.ts`, `src/app/api/replay/route.test.ts`

**Interfaces:**
- Consumes: `readSession` (Task 7); `dispatch` (Task 8); `getEnv`,
  `requireBearer` (Task 2).
- Produces:
  - `startReplay(sessionPath?: string): Promise<{ botId: string } | { error: "already_running"; botId: string }>` —
    loads `sessionPath` (default `fixtures/demo-session.jsonl`), allocates
    `replay-<n>` (monotonic counter from 1), rewrites each event's `botId`,
    dispatches status events immediately and other events at 350ms intervals,
    detached; holds an abort handle; at most 1 concurrent replay — a second
    start returns `{error, botId}` with the in-flight replay's id; a finished
    replay frees the slot.
  - `POST /api/replay` — `requireBearer` else 401; optional body
    `{"sessionPath": string}` restricted to paths inside `fixtures/` or
    `sessions/` (reject others with 400 — no path traversal); 201
    `{"botId"}`; already running → 409 `{"botId": "<in-flight id>"}`.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| replay runs | startReplay(), fake timers advanced | all fixture events dispatched in order under the new botId; final state `ended:true` (engine test) |
| custom path | startReplay("sessions/x.jsonl") with temp file | that file's events dispatched (engine test) |
| id allocation | two sequential replays | `replay-1`, then `replay-2` (engine test) |
| concurrency | second start while first running | `{error:"already_running", botId:"replay-1"}` (engine test) |
| no auth | POST /api/replay without header | 401 (route test) |
| route ok | valid token | 201 with botId (route test) |
| conflict | valid token, replay running | 409 with in-flight botId (route test) |
| traversal | body path `../secret` | 400 (route test) |

**Verify:** `npx vitest run src/lib/replay/engine.test.ts src/app/api/replay/route.test.ts`
→ all pass (≥1 test per behavior row, 8 rows).
**Commit:** `feat(replay): add replay engine and token-gated route`

---

## Task 14: Meeting Hook + Live Transcript Page

**Spec:** §2 (streaming transcript pane: finalized utterances, speaker names,
timestamps), §3 (browser folds SSE with the shared reducer); amendment 4
(partials).

**Files:**
- Create: `src/lib/meeting/use-meeting.ts`, `src/lib/meeting/use-meeting.test.ts`
  (jsdom pragma), `src/app/bots/[botId]/page.tsx`,
  `src/components/TranscriptPane.tsx`, `src/components/TranscriptPane.test.tsx`
  (jsdom pragma)

**Interfaces:**
- Consumes: `reduce`, `initialState`, `MeetingState` (Task 4);
  `matchKeywords`, `DEFAULT_KEYWORDS` (Task 5); SSE contract (Task 12,
  verbatim).
- Produces:
  - `useMeeting(botId: string): { state: MeetingState; connected: boolean }` —
    `EventSource` on `/api/bots/${botId}/events`, folds each message with
    `reduce`; browser-default auto-reconnect (SSE ids make resume correct).
  - `TranscriptPane({ utterances, partial, keywords }: { utterances: Utterance[]; partial: MeetingState["partial"]; keywords: string[] })` —
    renders utterances keyed by `Utterance.id`, speaker name + `m:ss`
    timestamp; keyword-matching utterances carry
    `data-testid="utterance-highlight"`; current partial rendered after the
    last final utterance with `data-testid="partial-utterance"` and a dimmed
    class.
  - `page.tsx` — client component (`"use client"`); Next.js 15 params are a
    Promise: `export default function Page({ params }: { params: Promise<{ botId: string }> })`
    with `const { botId } = use(params)`; calls `useMeeting(botId)`, renders
    `<TranscriptPane utterances={state.utterances} partial={state.partial} keywords={DEFAULT_KEYWORDS} />`
    plus a connected/disconnected indicator; Tasks 16a/16b/17 mount further
    panes around it (16b replaces the `DEFAULT_KEYWORDS` literal with page
    state).

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| fold | mock EventSource emits 2 transcript events | `state.utterances.length === 2`, `connected:true` (hook test) |
| render | utterances + partial props | speaker name, `m:ss`, text in DOM; `partial-utterance` node after last final (pane test) |
| highlight | utterance matching a keyword | `utterance-highlight` testid present on it, absent on others (pane test) |
| unique keys | distinct utterance ids | one DOM node per id (pane test) |

**Verify:** `npx vitest run src/lib/meeting/use-meeting.test.ts src/components/TranscriptPane.test.tsx`
→ all pass (≥1 test per behavior row, 4 rows); manual:
`curl -X POST http://localhost:3000/api/replay -H "Authorization: Bearer $APP_API_TOKEN"`
→ 201, open `http://localhost:3000/bots/<botId from the 201 response>` →
transcript streams in live.
**Commit:** `feat(ui): add useMeeting SSE hook and live transcript page`

---

## Task 15: Home Page + Server Actions

**Spec:** §2 (create/join form; replay entry point); amendment 6 (bot list).

**Files:**
- Create: `src/app/actions.ts`, `src/app/actions.test.ts`,
  `src/app/page.test.tsx` (jsdom pragma)
- Modify: `src/app/page.tsx` (`layout.tsx` is Task 1's — not touched here)

**Interfaces:**
- Consumes: `createBot` (Task 6); `listBots` (Task 8); `startReplay`
  (Task 13).
- Produces:
  - `type BotFormState = { error: string | null }`
  - `createBotAction(prev: BotFormState, formData: FormData): Promise<BotFormState>` —
    used with `useActionState`; invalid URL → returns `{error}` without
    calling `createBot`; success → `redirect("/bots/<id>")`.
  - `startReplayAction(): Promise<void>` — `startReplay()`; on
    `already_running` redirects to the in-flight replay's page, else to the
    new one. Actions run server-side; `APP_API_TOKEN` never reaches the
    browser.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| bad URL | `createBotAction(state, form("not-a-url"))` | returns `{error}`; `createBot` not called (actions test) |
| create | valid Meet URL | `createBot` called; redirect to `/bots/<id>` (actions test) |
| replay conflict | `startReplay` returns already_running with `replay-1` | redirect to `/bots/replay-1` (actions test) |
| empty home | no bots | join form + "Replay demo" button + one-line explainer (page test) |
| bot list | ≥1 bot | rows with botId, live/ended badge, link (page test) |

**Verify:** `npx vitest run src/app/actions.test.ts src/app/page.test.tsx` →
all pass (≥1 test per behavior row, 5 rows); `npm run build` passes; manual:
`npm run dev`, load `http://localhost:3000` with empty store → form + Replay
button visible; submit `not-a-url` → inline error; click Replay demo → URL
becomes `/bots/replay-<n>`.
**Commit:** `feat(ui): add home page with join form, bot list, and replay action`

---

## Task 16a: Passive Panes (Talk-Time, Participants, Chat)

**Spec:** §2 (talk-time meter, participant timeline); amendment 3 (chat).

**Files:**
- Create: `src/components/TalkTimeMeter.tsx`,
  `src/components/TalkTimeMeter.test.tsx` (jsdom pragma),
  `src/components/ParticipantTimeline.tsx`,
  `src/components/ParticipantTimeline.test.tsx` (jsdom pragma),
  `src/components/ChatFeed.tsx`, `src/components/ChatFeed.test.tsx` (jsdom
  pragma)
- Modify: `src/app/bots/[botId]/page.tsx` (mount the three panes)

**Interfaces:**
- Consumes: `MeetingState`, `ParticipantActivity`, `ChatMessage` (Task 4);
  `useMeeting` / page from Task 14.
- Produces:
  - `TalkTimeMeter({ talkTimeSeconds, participants }: { talkTimeSeconds: MeetingState["talkTimeSeconds"]; participants: ParticipantActivity[] })`
  - `ParticipantTimeline({ participants }: { participants: ParticipantActivity[] })`
  - `ChatFeed({ chat }: { chat: ChatMessage[] })` — distinct section under
    `ParticipantTimeline`, one row per message: speaker + `m:ss` + text.

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| talk time | ≥2 speakers with talk time | one bar per speaker; rendered % shares sum to 100 (meter test) |
| zero talk | participant with 0 seconds | listed, 0% bar, no NaN (meter test) |
| participants | join/leave events | rows with joined/left markers at `m:ss` (timeline test) |
| chat | ≥1 ChatMessage | row: speaker, `m:ss`, text (feed test) |

**Verify:** `npx vitest run src/components/TalkTimeMeter.test.tsx src/components/ParticipantTimeline.test.tsx src/components/ChatFeed.test.tsx`
→ all pass (≥1 test per behavior row, 4 rows); `npm run build` passes;
manual: `npm run dev`;
`curl -X POST http://localhost:3000/api/replay -H "Authorization: Bearer $APP_API_TOKEN"`
→ 201; open `http://localhost:3000/bots/replay-<n>` → bars sum to 100%
across ≥2 speakers; `ChatFeed` shows the fixture's chat message.
**Commit:** `feat(ui): add talk-time, participant, and chat panes`

---

## Task 16b: Keyword Panel + Page Keyword State

**Spec:** §2 (keyword flags panel — keywords editable in UI, seeded with
defaults).

**Files:**
- Create: `src/components/KeywordPanel.tsx`,
  `src/components/KeywordPanel.test.tsx` (jsdom pragma)
- Modify: `src/app/bots/[botId]/page.tsx` (keyword list in page-level
  `useState` seeded from `DEFAULT_KEYWORDS`, not persisted; passed to both
  `KeywordPanel` and `TranscriptPane`, replacing Task 14's `DEFAULT_KEYWORDS`
  literal)

**Interfaces:**
- Consumes: `Utterance` (Task 4); `matchKeywords`, `DEFAULT_KEYWORDS`
  (Task 5); `TranscriptPane` `keywords` prop (Task 14).
- Produces:
  - `KeywordPanel({ utterances, keywords, onKeywordsChange }: { utterances: Utterance[]; keywords: string[]; onKeywordsChange: (next: string[]) => void })` —
    DOM contract: `data-testid="keyword-input"` (add field),
    `data-testid="keyword-remove-<kw>"` (per-tag remove button),
    `data-testid="keyword-hit"` (each hit row).

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| seed | fresh render | editable tag list shows `DEFAULT_KEYWORDS` (panel test) |
| hits | utterances matching keywords | `keyword-hit` rows of (keyword, speaker, text) (panel test) |
| add | type in `keyword-input`, submit | `onKeywordsChange` called with the extended list (panel test) |
| remove | click `keyword-remove-<kw>` | `onKeywordsChange` called with the reduced list; hits recompute (panel test) |

**Verify:** `npx vitest run src/components/KeywordPanel.test.tsx` → all pass
(≥1 test per behavior row, 4 rows); `npm run build` passes; manual (replay
session as in 16a): ≥2 default-keyword hits listed; editing the keyword list
recomputes panel + transcript highlights without reload.
**Commit:** `feat(ui): add editable keyword panel`

---

## Task 17: Post-Call + Status Panels

**Spec:** §2 (post-call: recording playback, full transcript, per-speaker
stats), §6 (failure states with sub-code and human hint).

**Files:**
- Create: `src/components/StatusTimeline.tsx`,
  `src/components/StatusTimeline.test.tsx` (jsdom pragma),
  `src/components/PostCallPanel.tsx`, `src/components/PostCallPanel.test.tsx`
  (jsdom pragma)
- Modify: `src/app/bots/[botId]/page.tsx` (mount; flip to post-call on
  `state.ended`)

**Interfaces:**
- Consumes: `MeetingState`, `StatusEntry` (Task 4); Task 11b HTTP contract
  (`GET /api/bots/:botId` media, `GET /api/bots/:botId/transcript`).
- Produces:
  - `StatusTimeline({ statuses }: { statuses: StatusEntry[] })`
  - `PostCallPanel({ state, botId }: { state: MeetingState; botId: string })` —
    owns ALL media fetching: on mount when `state.ended` and botId is not
    `replay-`-prefixed, fetches `GET /api/bots/${botId}` for media and
    `GET /api/bots/${botId}/transcript` when available; polls the media
    endpoint every 10s (max 30 attempts) while `videoUrl` is null; computes
    per-speaker stats `{ participant: Participant; utteranceCount: number; talkSeconds: number }[]`.
    The page passes only `state` + `botId` (its Modify line stays "mount;
    flip to post-call on `state.ended`").

**Behavior:**

| Case | Input / state | Expected |
|------|---------------|----------|
| status timeline | any statuses | each entry: code, `sub_code` when present, hint from `STATUS_HINTS`, timestamp (timeline test) |
| fatal | status `fatal` | red banner: code + sub_code + exact hint string (timeline test) |
| waiting room | `in_waiting_room` | amber banner + exact hint (timeline test) |
| perm denied | `recording_permission_denied` | red banner + exact hint (timeline test) |
| ended, media ready | `ended` + videoUrl | `<video controls>`; per-speaker stats; transcript fetched from proxy route, rendered grouped by speaker (panel test with mocked fetch) |
| ended, processing | `ended`, null videoUrl, real bot | "media processing" note; re-fetch `GET /api/bots/:botId` every 10s, stops after 30 attempts (panel test, fake timers); manual "Refresh media" button |
| replay ended | `ended`, `replay-` id | "replay session — no media" note; stats + transcript from in-memory state, no proxy fetch (panel test) |

Failure-state banners (`fatal`, `in_waiting_room`,
`recording_permission_denied`) are verified by the component tests only — the
demo fixture's status sequence stays `joining_call → in_call_recording →
call_ended → done` (explicit deferral: no failure statuses in the fixture).

**Exact values:** `STATUS_HINTS: Record<string, string>` =
`joining_call` → "Bot is connecting to the meeting",
`in_waiting_room` → "Bot is waiting to be admitted — let it in",
`in_call_not_recording` → "In the call, recording not started",
`recording_permission_allowed` → "Recording approved by host",
`recording_permission_denied` → "Host denied recording permission",
`in_call_recording` → "Recording in progress",
`call_ended` → "Call over — processing media",
`done` → "Media ready",
`fatal` → "Bot failed — see sub-code".

**Verify:** `npx vitest run src/components/StatusTimeline.test.tsx src/components/PostCallPanel.test.tsx`
→ all pass (≥1 test per behavior row, 7 rows); `npm run build` passes;
manual (replay session as in 16a): all four fixture status hints visible;
post-call stats + transcript-from-state render.
**Commit:** `feat(ui): add status timeline and post-call panel`

---

## Task 18: Live Smoke (Capture + Validation Only)

**Spec:** §8 (risk: live demo, account transcription provider); amendments
12, 13; owner decisions: live smoke in scope (round 1), captured-session
replay (round 2), captures local-only (round 4).

**Files:**
- Create (add-only, **gitignored — never committed**, amendment 13):
  `fixtures/raw/captured.chat_message.json`,
  `fixtures/raw/captured.transcript-download.json`
- Append findings: `docs/mistakes-and-fixes.md`
- **No source-code edits in this task** — code fixes are Tasks 18a/18b/18c,
  each triggered by a failing checklist row below.

**Capture mechanism:** run the dev server with raw logging and a log file:
`DEBUG_RAW_WEBHOOK=1 npm run dev 2>&1 | tee raw.log` (Task 10's realtime
route prints `RAW_WEBHOOK <json>` lines). Extract:
`grep 'RAW_WEBHOOK' raw.log | grep chat_message | tail -1 | sed 's/^.*RAW_WEBHOOK //' > fixtures/raw/captured.chat_message.json`;
`curl -s <ngrok>/api/bots/<id>/transcript > fixtures/raw/captured.transcript-download.json`.
Trigger comparison for 18a/18c:
`diff <(jq -S 'paths' fixtures/raw/participant_events.chat_message.json) <(jq -S 'paths' fixtures/raw/captured.chat_message.json)`
→ non-empty diff = trigger fires (same jq-paths check for the transcript
shape vs Task 11b's proposed shape). `raw.log` is deleted in teardown.

**Interfaces:** none produced. Requires: Recall test account, ngrok running,
dashboard status-webhook configured to `<ngrok>/api/webhooks/recall/status`.

**Behavior (manual checklist — each row's observable is the pass criterion):**

| Case | Input / state | Expected |
|------|---------------|----------|
| create | `curl -X POST <ngrok>/api/bots -H "Authorization: Bearer $APP_API_TOKEN" -d '{"meetingUrl":"<real Meet URL>"}'` | 201 with botId |
| unauthenticated | same curl without header; also `GET /api/bots` without header | both 401 |
| joins | watch `GET /api/bots/:id` | `joining_call` within 60s; bot visible in the Meet call |
| transcribes | speak in the call | utterance appears; failure → trigger Task 18b |
| chat capture | send a chat message in Meet | raw body saved to `fixtures/raw/captured.chat_message.json`; nesting differs from `fixtures/raw/participant_events.chat_message.json` → trigger Task 18a |
| transcript shape | after `done`, save proxy response to `fixtures/raw/captured.transcript-download.json` | parses with Task 11's proposed shape; mismatch → trigger Task 18c |
| post-call | open `/bots/<id>` after done | video plays, transcript renders |
| captured replay | `curl -X POST .../api/replay -H "Authorization: Bearer $APP_API_TOKEN" -d '{"sessionPath":"sessions/<botId>.jsonl"}'` | 201; the captured live session replays in the UI |

**Abort path:** if the bot fails to join or transcription errors persist
after Task 18b — stop, record in `docs/mistakes-and-fixes.md`, do not proceed
to Task 19 until resolved or the live path is explicitly descoped by the
owner.

**Teardown (after the captured-replay row, before Task 19/20):** remove the
bot from the call (leave-call via dashboard or
`POST ${base}/bot/<id>/leave_call/`); kill the ngrok tunnel; rotate
`REALTIME_WEBHOOK_TOKEN` if the tunnel URL was shared; delete `raw.log`;
decide the captured session's fate — delete with the fail-closed sequence
`ROOT="$(git rev-parse --show-toplevel)" && test -n "$ROOT" && test -d "$ROOT/sessions" && rm -rf "$ROOT/sessions"`
then `ls -1 sessions 2>/dev/null` → empty, OR retain a single consented
session for the demo, recording its filename as consented in
`docs/mistakes-and-fixes.md`; either way `sessions/` is gitignored and never
published.

**Verify:** the checklist executed once end-to-end; findings + triggered
follow-up tasks recorded in `docs/mistakes-and-fixes.md`.
**Commit:** `test(live): record live smoke results and raw captures`

---

## Task 18a: Chat-Nesting Fix (conditional — only if triggered by Task 18)

**Spec:** §4 (exact payload shapes verified against live capture);
amendments 3, 12, 13.

**Files:**
- Modify: `fixtures/raw/participant_events.chat_message.json` (replace with a
  **redacted synthetic copy** of the captured payload — same JSON structure,
  synthetic names/ids/text per amendment 13), `src/lib/recall/events.ts`
  (the `data.data.data.text` accessor), `src/lib/recall/events.test.ts`
  (only if assertions reference the old nesting)

**Behavior:** update fixture AND accessor together so the Task 3 suite passes
against the redacted copy unmodified (structure identical to the local
capture: `jq -S 'paths'` diff between the two → empty).

**Verify:** `npx vitest run src/lib/recall/events.test.ts` → all pass;
`npx vitest run` → all green.
**Commit:** `fix(recall): correct chat message payload nesting from live capture`

---

## Task 18b: Provider Swap (conditional — only if triggered by Task 18)

**Spec:** §5.4 (fall back to Meet captions if the test account lacks
streaming), §8 (risk: account lacks Recall streaming transcription).

**Files:**
- Modify: `src/lib/recall/client.ts` (`TRANSCRIPT_PROVIDER` →
  `{ "meeting_captions": {} }`), `src/lib/recall/client.test.ts` (no
  expectation change needed — assertions reference the constant; touch only
  if a literal slipped in)

**Behavior:** one-constant swap; reason recorded in
`docs/mistakes-and-fixes.md`.

**Verify:** `npx vitest run src/lib/recall/client.test.ts` → all pass; a
re-run of Task 18's "transcribes" row succeeds.
**Commit:** `fix(recall): fall back to meeting_captions transcription provider`

---

## Task 18c: Transcript-Renderer Fix (conditional — only if triggered by Task 18)

**Spec:** §2 (post-call full transcript fetch), §4 (media_shortcuts
transcript retrieval); amendments 12, 13.

**Files:**
- Modify: `src/components/PostCallPanel.tsx` (renderer for the actual
  download shape), `src/components/PostCallPanel.test.tsx` (test fixture
  updated to a **redacted synthetic copy** of the captured shape per
  amendment 13)

**Behavior:** renderer parses the local
`fixtures/raw/captured.transcript-download.json` unmodified (verified
locally); the committed test fixture is the redacted structural copy;
tolerates unknown extra fields.

**Verify:** `npx vitest run src/components/PostCallPanel.test.tsx` → all
pass; Task 18's "post-call" row re-run succeeds.
**Commit:** `fix(ui): render post-call transcript per captured download shape`

---

## Task 19: README, Docs, Spec Amendments

**Spec:** §9 (deliverable shape), §2 (docs in scope); amendments 1–11 written
into the spec.

**Files:**
- Modify: `README.md`, `docs/mistakes-and-fixes.md`, `.env.example`
  (comments), `docs/specs/2026-07-30-recall-realtime-copilot-design.md`
  (mark "as-built": §3 diagram to as-built paths; §2/§4 amended for chat,
  partials, auth, hand-authored fixture; §3/§5.8/§6 amended for the realtime
  query-token mechanism and dedupe scope; §2 seam note per amendment 11).

**Behavior (README required sections, in order):**

| Case | Input / state | Expected |
|------|---------------|----------|
| hero | — | what it is, screenshot/GIF (MUST be captured from a `fixtures/demo-session.jsonl` replay session — synthetic participants only, never the Task 18 live run), why this demo (customer-relevance paragraph from spec §1) |
| quickstart | — | prerequisites (Node 20+, Recall API key, ngrok); numbered steps: clone/install → `.env` from `.env.example` → start ngrok + set dashboard webhook → `npm run dev` → paste Meet URL; plus "no account? Replay demo button" path |
| architecture | — | as-built diagram + 4–6 sentence walkthrough |
| extension points | — | table: swap keyword matcher for an LLM (seam: reducer/`useMeeting` fold + post-call transcript — the spec's `onUtterance` seam, amendment 11), other platforms (meeting URL only), async transcription, calendar auto-join — each with a file pointer |
| API surface | — | table of Recall endpoints/webhooks used (as-built) |
| testing + E2E | — | `npm test`; manual checklists: replay run, Task 18 live run, bad-signature/bad-token 401s |
| limitations | — | in-memory single-process state; pre-signed URL expiry; dev-only ngrok; per-bot read routes unauthenticated (EventSource constraint) and bot ids visible in tunnel/access logs while those routes return full transcript PII; session logs hold real-transcript PII on local disk (dev-only, `rm -rf "$(git rev-parse --show-toplevel)/sessions"`, consent is operator's responsibility); realtime token visible in URL logs (rotation note) |

**Verify:** `npx vitest run` all green; `npm run build` + `npm run lint`
clean; replay of `fixtures/demo-session.jsonl` renders every UI feature
(transcript incl. partial + highlights, talk-time, participants, chat,
keyword panel ≥2 hits, status hints, post-call stats + transcript-from-state)
— each observed and checked off.
**Commit:** `docs: add README and finalize docs and spec as-built amendments`

---

## Task 20: Publish Public Repo

**Spec:** §9 (public GitHub repo). **A public push is not revertible** — if a
secret or private file is found after publishing, the rollback is: rotate
`RECALL_API_KEY`, `RECALL_WEBHOOK_SECRET`, `REALTIME_WEBHOOK_TOKEN`,
`APP_API_TOKEN` (Recall dashboard + `.env`), delete the repo, re-create from
clean history.

**Pre-publication gates (ALL must pass before `git remote add`/push; each
expected result is "empty output" unless stated):**
1. `git ls-files | grep -E '^(sessions/|\.env$)'` → empty;
   `git ls-files fixtures/raw | grep captured` → empty.
2. `git log --all --name-only | grep -i "DXE Technical Interview"` → empty.
3. `git log --all -p -- . ':(exclude).env.example' | grep -E 'whsec_[A-Za-z0-9]|RECALL_API_KEY=.+|REALTIME_WEBHOOK_TOKEN=.+|APP_API_TOKEN=.+|PUBLIC_WEBHOOK_URL=.+|[?&]token=[A-Za-z0-9_-]{8,}|Authorization: Bearer [A-Za-z0-9]{8,}'`
   → empty (history, not just HEAD; this includes the committed
   `docs/mistakes-and-fixes.md`, where Task 18 pastes curl output);
   `grep -nE '=.+' .env.example` → empty (every line a bare `VAR=`).
4. `git check-ignore -v .env sessions/ "DXE Technical Interview.pdf" fixtures/raw/captured.x`
   → a rule printed for all four.
5. `ls -1 sessions 2>/dev/null` → empty OR exactly the one filename recorded
   as consented in `docs/mistakes-and-fixes.md` (Task 18 teardown done).
6. Any committed image (README screenshot/GIF) shows only the synthetic
   replay session — `git ls-files '*.png' '*.gif' '*.jpg'` listed and each
   visually confirmed to contain no real participant name or transcript
   text.

**Files:** none (git remote + push only).

**Behavior:** publish with
`gh repo create <owner>/recall-meeting-copilot --public --source=. --remote=origin --push`
— repo name/owner **(proposed — confirm with owner at execution time)**.

**Verify:** all five gates green (paste outputs into
`docs/mistakes-and-fixes.md` if any required action); anonymous
`git ls-remote https://github.com/<owner>/recall-meeting-copilot` succeeds.
**Commit:** none (push only).
