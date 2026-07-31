# Recall Meeting Copilot

A real-time meeting dashboard built directly on the [Recall.ai](https://recall.ai)
API. Paste a Google Meet URL, a Recall bot joins the call, and the browser
streams the meeting live on **one shared time axis** — transcript, keyword
flags, joins and leaves, and chat all against the same column. When the call
ends the page flips to post-call mode with the recording, the full transcript
and per-speaker stats. Export the whole meeting as Markdown or JSON at any point.

It is deliberately **LLM-free**: there is no model call anywhere in the repo.
The insight layer is a pure keyword matcher that marks where you would graft
your own AI on, which keeps the Recall API the only interesting thing in it.

![Live meeting dashboard driven by the bundled synthetic fixture: a vitals strip carrying a RECORDING phase pill, a stacked talk-time share bar, elapsed / utterances / flags counts and an Export menu, with the bot-status stepper folded in below it, and a shared time axis carrying joins, speech and keyword-flagged utterances beside a tabbed Flags / People / Chat rail](docs/images/live-view.png)

*Mid-call, driven by the bundled synthetic fixture — fictional speakers, not a
real meeting.*

## Try it without a Recall account

The replay path needs no API key, no tunnel and no account. It streams a
bundled synthetic session through exactly the same pipeline live webhooks use,
so the UI cannot tell the difference.

```bash
git clone https://github.com/FrankieSoltero/recall-meeting-copilot.git
cd recall-meeting-copilot
npm install
cp .env.example .env.local   # fill with throwaway values; it just has to parse
npm run dev
```

Open <http://localhost:3000> and hit **Replay demo**. It runs for about 14
seconds, then flips to post-call.

## Run it against a real meeting

**You need:** Node 20+, a Recall.ai API key and its region, and a public HTTPS
tunnel to `localhost:3000` so Recall can deliver webhooks.

1. **Start a tunnel** and copy the HTTPS URL it prints.

   ```bash
   cloudflared tunnel --url http://localhost:3000   # no account needed
   ```

   > Quick-tunnel hostnames **change every restart**. When one does, update
   > `PUBLIC_WEBHOOK_URL` *and* the endpoint in the Recall dashboard, then
   > create a new bot — existing bots keep pointing at the dead URL.

2. **Fill in `.env.local`.** All six variables are documented inline in
   `.env.example` and validated at startup, which fails fast and names anything
   missing. Generate `REALTIME_WEBHOOK_TOKEN` and `APP_API_TOKEN` yourself
   (`openssl rand -hex 32` each). `RECALL_REGION` is the only optional one.

3. **Register the status webhook** in the Recall dashboard → **Webhooks** →
   **Add Endpoint**, pointing at `<your-public-url>/api/webhooks/recall/status`,
   subscribed to `bot.*`. Copy the signing secret (`whsec_…`) into
   `RECALL_WEBHOOK_SECRET`. This step is dashboard-only — Recall exposes no
   public API for managing webhook endpoints. The *real-time* endpoint needs no
   setup; the app registers it per bot at creation.

4. **`npm run dev`**, paste a Google Meet URL, and admit the bot from the
   waiting room when the phase pill says so — it cannot record until you do.

## What's in the repo

```
src/lib/recall/     Recall client + event schemas/normalizer
src/lib/meeting/    reducer, in-memory store, session log, useMeeting hook,
                    phase / format / metrics / speaker-color, report + export
src/lib/insights/   keyword matcher — the LLM-free seam
src/lib/replay/     JSONL replay engine
src/app/api/        webhook ingest, bot routes, SSE, transcript proxy, replay
src/components/     timeline, tabbed rail, export menu, post-call, vitals
fixtures/           hand-authored demo session + raw event envelopes
docs/               deep dive, specs, plans, plan reviews, mistakes log
```

Every webhook is appended to a JSONL session log, so any session can be replayed
through the identical pipeline. State is in-memory and single-process by design.

## Testing

```bash
npm test        # 389 tests across 35 files, Vitest
npm run build
npm run lint
```

## Going deeper

**→ [Deep dive](docs/deep-dive.md)** — architecture and the event pipeline, the
interface rationale, extension points, the exact Recall API surface used,
[what a live run caught that a green test suite did not](docs/deep-dive.md#what-the-live-smoke-caught),
and the full list of limitations.

Other documents:

| Document | What it is |
|---|---|
| [`docs/specs/`](docs/specs/) | As-built design specs — the main app, and transcript export |
| [`docs/plans/`](docs/plans/) | The implementation plan the build followed |
| [`docs/plan-reviews/`](docs/plan-reviews/) | Review rounds the plan went through before execution |
| [`docs/mistakes-and-fixes.md`](docs/mistakes-and-fixes.md) | Running log of defects and their fixes |
