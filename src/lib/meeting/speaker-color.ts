/**
 * Speaker colour assignment — the seam between a participant and the palette.
 *
 * Every pane that tints a speaker (transcript, timeline, talk-time meter, chat)
 * goes through here, so a participant keeps the same colour across panes and
 * across reloads: the assignment is a pure function of the participant id, with
 * no state, no ordering dependency, and no randomness.
 *
 * EXTENSION SURFACE: the design ships three brand speaker colours. Adding a
 * fourth is a two-line change and nothing else — add a `--color-speaker-4`
 * token to the speaker group in `src/app/globals.css`, then widen
 * `SPEAKER_COLOR_COUNT` and the `SpeakerColorIndex` union below. No component
 * needs to change, because no component names a speaker colour directly.
 */

/** How many speaker colour tokens the palette defines. */
const SPEAKER_COLOR_COUNT = 3;

/** The slots a speaker can be assigned to; 1-based to match the token names. */
export type SpeakerColorIndex = 1 | 2 | 3;

/**
 * Maps a participant id to a stable colour slot.
 *
 * Modulo over the slot count: deterministic, collision-tolerant (a fourth
 * speaker reuses the first colour rather than going unstyled), and independent
 * of join order — two panes rendering the same participant always agree.
 *
 * Ids are offset by one so that participant `1` lands on speaker colour `1`,
 * which is what a developer reading the DOM expects. Non-finite or fractional
 * ids are normalised rather than rejected: an unstyled speaker is a worse
 * failure than a slightly arbitrary but consistent colour.
 */
export function speakerColorIndex(participantId: number): SpeakerColorIndex {
  const id = Number.isFinite(participantId) ? Math.trunc(participantId) : 0;

  // Double modulo keeps negative ids inside the slot range.
  const slot =
    (((id - 1) % SPEAKER_COLOR_COUNT) + SPEAKER_COLOR_COUNT) %
    SPEAKER_COLOR_COUNT;

  return (slot + 1) as SpeakerColorIndex;
}

/**
 * The CSS custom property reference for a participant's speaker colour, e.g.
 * `"var(--color-speaker-2)"`.
 *
 * Returning a `var()` reference rather than a literal colour is what keeps the
 * palette swappable: components inherit light/dark handling and any future
 * rebrand for free, because the value is resolved by the stylesheet at paint
 * time and never baked into the markup.
 */
export function speakerColorVar(participantId: number): string {
  return `var(--color-speaker-${speakerColorIndex(participantId)})`;
}
