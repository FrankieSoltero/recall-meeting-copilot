/**
 * Shared display formatting for meeting UI.
 *
 * These helpers were previously copy-pasted into six components, and the copies
 * had drifted: the live panes floored fractional seconds while the post-call
 * panes rounded them, so the *same* utterance rendered `0:32` during the call
 * and `0:33` afterwards. This module is the single implementation, and it makes
 * the floor-vs-round question explicit rather than accidental:
 *
 *   - `formatTimestamp` FLOORS  — a timestamp is a moment, not a quantity.
 *   - `formatDuration`  ROUNDS  — a duration is a quantity being reported.
 */

/** Renders a non-negative whole-second count as `m:ss`. */
function toClock(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Formats seconds-from-recording-start as `m:ss`.
 *
 * Uses `Math.floor`, deliberately: a timestamp marks the moment something
 * *started*, so 32.6s is "we were 32 seconds in", not 33. Rounding here would
 * claim an utterance began at a second it had not yet reached, and would make
 * the same utterance render differently in a live pane than in a post-call one.
 *
 * Minutes are intentionally not wrapped at 60 — a 75-minute meeting reads
 * `75:04` rather than restarting, which is what a meeting timeline wants.
 *
 * Non-finite and negative inputs collapse to `0:00`: transport data is
 * untrusted, and `NaN:NaN` in the transcript is worse than a benign zero.
 */
export function formatTimestamp(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";

  return toClock(Math.max(0, Math.floor(seconds)));
}

/**
 * Formats an elapsed duration (e.g. total talk time) as `m:ss`.
 *
 * Same shape as `formatTimestamp`, opposite rounding on purpose: a duration is
 * a measured quantity, so `Math.round` is the honest report — 32.6 seconds of
 * speech is closer to 33 than to 32. Keep the two functions distinct rather
 * than collapsing them; the divergence is the point, not an oversight.
 *
 * Non-finite and negative inputs collapse to `0:00`, as above.
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";

  return toClock(Math.max(0, Math.round(seconds)));
}

/**
 * Display name for a participant; meeting platforms omit the name surprisingly
 * often (dial-in callers, bots, participants who joined before the roster
 * synced), so the fallback is a normal path rather than an error path.
 *
 * The fallback is `Speaker <id>`, NOT a shared "Unknown speaker": the id is the
 * only identity a nameless participant has, and two nameless participants in
 * the same meeting must stay distinguishable. A shared label would silently
 * merge them into one apparent speaker across the transcript, the talk-time
 * meter and the timeline — losing information the transport did deliver.
 */
export function speakerName(participant: {
  id: number;
  name: string | null;
}): string {
  const name = participant.name?.trim();

  return name !== undefined && name !== "" ? name : `Speaker ${participant.id}`;
}
