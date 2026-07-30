# Mistakes and Fixes

A running log of mistakes made during this project and how they were fixed.
One entry per lesson; newest last.

## Format

- **Date** — YYYY-MM-DD
- **Context** — what was being attempted
- **Mistake** — what went wrong
- **Fix** — what was changed
- **Lesson** — the rule to follow next time

---

## 2026-07-30 — `create-next-app` refuses a non-empty directory

- **Context:** Task 1, scaffolding Next.js into an existing repo root that
  already held `.gitignore`, `docs/`, `.soltero/`, a private PDF, and `.env`.
- **Mistake:** Assumed `create-next-app .` would merge into the existing
  directory. It aborted: "The directory recall_tech contains files that could
  conflict: .env, .soltero/, DXE Technical Interview.pdf".
- **Fix:** Scaffolded into a sibling temp directory (`scaffold-tmp/`), moved
  the generated files up to the repo root, merged the generated `.gitignore`
  with the pre-existing project entries, renamed the package back to
  `recall_tech`, and deleted the temp directory.
- **Lesson:** When bootstrapping a generator into a repo that already has
  content, scaffold into a temp directory and move the output in. Also
  re-check `.gitignore` afterwards — generators overwrite it wholesale.

---

## 2026-07-30 — Svix delivers Standard-Webhooks header names, not `svix-*`

- **Context:** Task 18 live smoke. The status webhook endpoint was registered in
  the Recall dashboard and pointed at a cloudflared tunnel; the mocked route
  suite was green.
- **Mistake:** `src/app/api/webhooks/recall/status/route.ts` hard-required
  `svix-id` / `svix-timestamp` / `svix-signature` and returned 401 *before*
  calling `Webhook.verify`. Recall's Svix deployment actually sends the
  Standard-Webhooks names `webhook-id` / `webhook-timestamp` /
  `webhook-signature`, so every genuine delivery was rejected with a perfectly
  valid signature. The route tests could not catch it: they constructed the
  requests themselves, using the same header names the route expected.
- **Fix:** `238a3ca` — read the signature triple from either family
  (`svix-*` preferred), requiring all three headers of *one* family so a stray
  header from the other cannot splice a half-valid triple, then normalize onto
  the `svix-*` names the library accepts. Reproduced locally byte-for-byte
  before the fix (`webhook-*` → 401, `svix-*` → 200, same body and secret) and
  re-verified against live Recall deliveries after (401 → 200).
- **Lesson:** A signature library's canonical header names are not necessarily
  the names on the wire. When a test both writes and reads the request, it
  proves internal consistency, not wire compatibility — the only way to know is
  a real delivery.

---

## 2026-07-30 — Default `recallai_streaming` config emits zero partials

- **Context:** Task 18 live smoke, first real bot in a Google Meet call, with
  `recording_config.transcript.provider` set to `{ recallai_streaming: {} }`.
- **Mistake:** Assumed the provider's default mode would stream. It does not:
  Recall buffered **130 seconds** of continuous speech into a *single*
  `transcript.data` event of 126 words and emitted **zero**
  `transcript.partial_data` events. A dashboard whose whole premise is
  "real-time" showed an empty pane for over two minutes and then dumped one
  block. The default optimizes accuracy, not latency.
- **Fix:** `a0c8c0a` — `TRANSCRIPT_PROVIDER` now sets
  `mode: "prioritize_low_latency"`. The next bot streamed 202
  `transcript.partial_data` and 36 `transcript.data` events. Note that
  `recording_config` is fixed at bot creation, so verifying the change required
  creating a *new* bot, not reconfiguring the existing one.
- **Lesson:** For a real-time feature, an API default is a claim to verify, not
  a baseline to build on — and verify it against wall-clock behavior, not just a
  201 response. Config that is immutable after creation makes every iteration
  cost a fresh resource; budget for that.

---

## 2026-07-30 — Low-latency mode requires `language_code`, and only accepts `"en"`

- **Context:** Applying the low-latency fix above, immediately after `a0c8c0a`.
- **Mistake:** Set `mode: "prioritize_low_latency"` alone. Create-bot came back
  HTTP 400: `"language_code other than english is not supported in low latency
  mode"` — even though no language had been specified at all. Then guessed at
  the value: `"en-US"` and `"english"` were both rejected as `is not a valid
  choice`.
- **Fix:** `77a922e` — pin `language_code: "en"` alongside the mode, with the
  probing results recorded in the `TRANSCRIPT_PROVIDER` doc comment so the next
  reader does not repeat the guessing.
- **Lesson:** Enabling one option can make a second option mandatory, and the
  error text names the field without naming its accepted values. When a
  validator rejects a guess, record the values you tried and the exact message —
  that is the cheapest documentation of an undocumented enum.

---

## 2026-07-30 — Status webhooks arrive out of order

- **Context:** Task 18 live smoke, watching the bot-status timeline while the
  bot sat in the Meet waiting room.
- **Mistake:** The reducer appended `StatusEntry` values in arrival order,
  assuming delivery order matched event order. It does not: the live run
  received `in_waiting_room` (`updated_at` 02:14:42) *after*
  `in_call_not_recording` (02:14:45). The UI therefore showed a stale "current"
  status — a bot waiting to be admitted looked like it was still "connecting",
  so the operator did not know to admit it. The demo-critical failure was the
  wrong instruction on screen, not the wrong array order.
- **Fix:** `2c2c3d0` — insert status entries ordered by `updatedAt`, stable on
  ties so equal timestamps keep arrival order. The ordering is covered by tests
  that were confirmed revert-sensitive.
- **Lesson:** Webhook delivery being at-least-once is well known; that it is
  also *unordered* is easy to forget. Any event that carries its own timestamp
  should be ordered by that timestamp, not by arrival — especially when a human
  reads the last row as "what is happening now".

---

## 2026-07-30 — What the live run confirmed (not everything was a defect)

- **Context:** Two payload shapes had been hand-authored from the published
  docs and carried through the build as explicit `(proposed — confirm)` guesses
  with conditional fix tasks queued behind them (amendment 12): the chat-message
  text nesting and the post-call transcript download JSON.
- **Mistake:** None — both guesses were correct. Chat text really is at
  `data.data.data.text`, and the transcript download really is an array of
  `{ participant, words: [{ text, start_timestamp, end_timestamp }] }`. The
  conditional fix tasks (18a, 18c) never fired.
- **Fix:** N/A. The captured payloads were compared structurally against the
  committed fixtures, then deleted with the rest of the live-run data per the
  PII teardown.
- **Lesson:** Marking a guess as a guess, with a named confirming step and a
  pre-planned fix task, costs almost nothing and removes the temptation to
  quietly treat an assumption as a fact. Recording the *negative* result matters
  too: "we checked and it was right" is evidence, and without it the next reader
  re-does the check.

