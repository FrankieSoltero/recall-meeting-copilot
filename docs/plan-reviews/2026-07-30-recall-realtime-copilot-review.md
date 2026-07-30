# Plan Review — Recall Real-Time Copilot

> **FINAL DISPOSITION (2026-07-30): APPROVED BY OWNER at 86.6/100.**
> Round 4 (workflow `wf_4db2367d-fd4`): overall 86.6, zero floor breaches
> (D1 88, D2 88, D3 86, D4 89, D5 82, D6 86); every remaining finding
> minor/mechanical except one owner decision (live-capture PII → captures
> gitignored, redacted synthetic copies committed). The owner explicitly
> directed acceptance above an 86 threshold, overriding the default ≥95
> council gate. All round-4 mechanical fixes and the capture decision were
> applied to the plan (rev 5) before execution. Score trajectory:
> 80 → 81.8 → 85.5 → 86.6.

---

# Round 1

**Plan:** `docs/plans/2026-07-30-recall-realtime-copilot.md`
**Spec:** `docs/specs/2026-07-30-recall-realtime-copilot-design.md`
**Council run:** 2026-07-30, workflow `wf_f8305d3b-3ab` (6 graders, skeptics on ≥90)

## Verdict

> **BLOCKED — do not execute.** Overall 80/100 (gate ≥95). Floor breaches:
> D1 = 78, D5 = 74 (floor 80).

## Score Table

| Dimension | Weight | Grader | Skeptic misses | Final |
|---|---|---|---|---|
| D1 Task decomposition & ordering | 15 | 78 | 0 | **78** ⛔ |
| D2 Verifiability | 20 | 81 | 0 | 81 |
| D3 Spec fidelity & traceability | 20 | 82 | 0 | 82 |
| D4 Concreteness | 15 | 84 | 0 | 84 |
| D5 Risk & reversibility | 15 | 74 | 0 | **74** ⛔ |
| D6 Consistency & completeness | 15 | 80 | 0 | 80 |
| **Overall** | | | | **80 — BLOCKED** |

## Blocking Findings (evidence-quoted)

1. **D1 — fixture ordering inversion.** `fixtures/demo-session.jsonl` is
   produced in Task 9 but consumed by Task 7's `POST /api/replay` and by Task
   8's own Verify line ("replay mode renders … without network"). As
   sequenced, Task 8 cannot be verified. → Split fixture into its own task
   before the routes.
2. **D1 — bundling.** Task 7 ships six route files spanning two auth
   mechanisms + SSE + replay as one unit; Task 8 ships two pages, six
   components, and a hook as one unit; Task 9 bundles fixture + README; Task 6
   bundles log + store. → Split (7a–7d, 8a–8d, 6a/6b, fixture task).
3. **D2 — routes and UI verified only by `npm run build` + vague manual
   check.** → Add route test file with one assertion per contract clause;
   enumerated manual checklist mirroring the UI behavior rows; `use-meeting`
   test.
4. **D3 — no per-task spec traceability.** Only Task 9 cites spec sections. →
   Add a `Spec:` line to every task.
5. **D5 — `create-next-app` into a non-empty repo root with no blast-radius /
   rollback statement, tiered `mechanical`.** → Precondition (clean tree,
   recorded HEAD), enumerate overwrite candidates, rollback command; raise
   tier.
6. **D5 — ngrok tunnel exposes unauthenticated `POST /api/bots` (spends the
   real Recall API key) and `POST /api/replay`.** → OWNER DECISION (Q1 below).
7. **D5 — JSONL session logs persist meeting transcripts/PII to disk with no
   retention/disposal statement.** → OWNER DECISION (Q2 below).
8. **D6 — `GET /api/bots/:botId` calls `getBot` for replay ids (which don't
   exist on Recall) and has no `RecallApiError` branch.** → Replay-prefix
   branch + error mapping.

## Owner Questions (presented to owner; not answered by the fixer)

1. **Route auth:** protect `POST /api/bots` + `POST /api/replay` with a
   bearer token (same env token or separate), or accept the exposure for a
   demo with a documented note?
2. **Session-log PII:** document dev-only + manual `rm -rf sessions/`
   disposal, or implement a TTL/cleanup?
3. **Post-call transcript:** spec §2 says "full transcript fetch" — add a
   transcript proxy route + in-app rendering, or amend spec to a download
   link only?
4. **Live verification:** is a live-account smoke step (real Meet URL → 201 →
   `joining_call` within 60s) in scope, or defer with a stated reason?

## Recommended (minor, mechanical — applied in fix round)

Env test file in Task 1; Done-criteria section; deterministic fixture origin +
required event counts; chat-payload nesting marked `(proposed — confirm)` with
a named capture checkpoint; enumerate component/fixture file paths; literal
scaffold command + vitest environment; replay id format + concurrency cap
(409) + `replay-` log prefix; dependency-table file-list corrections
(`[botId]`, hook, layout, `.env.example`); 400-vs-200 webhook disambiguation;
realtime-dedup deferral sentence; media re-fetch loop for the "processing"
state; status-code → human-hint map; `listBots` labeled as addition beyond
spec; spec-path deviation note (`lib/events/*` → `src/lib/meeting/*`); repo
publication step; query-string-token trade-off note.

## Next Step

Fix round 1: apply mechanical fixes, obtain owner answers, then re-convene the
full council (round 2) on the edited plan. No execution before PASS.

---

# Round 2 — 2026-07-30, workflow `wf_ad7bcd39-d6f`

> **BLOCKED.** Overall 81.8 (gate ≥95). Floor breach: D6 = 76.
> D1 80, D2 82, D3 84, D4 86, D5 82, D6 76.

**Headline catches:** Task 1 committed the private interview PDF and Task 18
pushed it to a public repo (D1/D5 blocking); `GET /api/bots` enumerated bot
ids, defeating the "unguessable ids" justification for open read routes (D5
blocking); interface contradictions — SSE disconnect test needed a
`subscriberCount` API that didn't exist, `startReplayAction` needed the
in-flight botId the engine didn't return, `createBotAction(): Promise<void>`
couldn't carry the form error (D6 blocking); Task 14/16/17 behavior rows had
no verifying tests (D2 blocking); chat + partials + hand-authored fixture were
scope beyond the approved spec (D3, owner).

**Owner decisions (round 2):** PDF gitignored, never committed; chat kept and
spec amended; `startReplay(sessionPath?)` so captured live sessions replay;
bearer token on `GET /api/bots`. Docs directory standardized to lowercase
`docs/` (flagged default).

**Fix round 2 → plan rev 3:** 20 tasks (env module split from scaffold;
[continued below]

---

# Round 3 — 2026-07-30, workflow `wf_a5c2942c-fce`

> **BLOCKED.** Overall 85.5 (gate ≥95). No floor breaches (D1 80, D2 88,
> D3 88, D4 88, D5 85, D6 82). Third fix round exhausted → plan sent back to
> authoring (lean-plans) per skill; rev 4 produced, fresh council cycle
> convened.

**Headline catches:** Task 16 still a "build the widget" bundle; no owning
task for the constant-time token comparison (three parallel implementers
would each invent it); Task 18's licensed `TRANSCRIPT_PROVIDER` swap would
red Task 6's exact-body test with no task owning the fix; duplicate realtime
deliveries would inflate talk-time (reducer had no dedupe); missing component
tests for the insight panes; three more undeclared spec divergences (realtime
token vs "signature", dedupe scope, `onUtterance` seam).

**Re-authoring → plan rev 4:** shared `src/lib/auth.ts`
(`requireBearer`/`requireQueryToken`, `timingSafeEqual`) produced by Task 2
and consumed by Tasks 10/11/13; Task 16 split into 16a (passive panes) and
16b (keyword panel), each with component tests; Task 18 reduced to
capture/validation only with conditional single-module fix tasks 18a/18b/18c;
`TRANSCRIPT_PROVIDER` exported and asserted by reference; reducer drops
duplicate `Utterance.id` (talk-time safe); `Utterance.end = lastWord.end ??
lastWord.start` pinned; partial slot declared last-writer-wins; deviations
9–11 added and routed into Task 19's spec edits; per-task expected-test
counts; publish command pinned as `gh repo create <owner>/recall-meeting-copilot
--public` (name proposed — confirm); gate 3 grep scoped to exclude
`.env.example`; per-bot read-route exposure justified via the EventSource
header constraint and named in README limitations.

---

**Fix round 2 → plan rev 3 (continued):** 20 tasks (env module split from scaffold;
publication split out with 5 pre-publication gates + irreversibility/rotation
note); dependency table corrected (Task 18 depends on 10–17 and lists every
file it may touch); component/route/action/page test files added for every
behavior row; `subscriberCount`, `BotFormState`/`useActionState` signature,
`already_running` returns botId, `HEARTBEAT_MS` exported + tested; Task 18
teardown + abort path; all amendments declared in a numbered deviation block
written into the spec by Task 19.
