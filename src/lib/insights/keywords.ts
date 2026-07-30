/**
 * Pure keyword flagging for meeting transcript text.
 *
 * Deliberately dependency-free and LLM-free: matching is plain literal string
 * matching so results are deterministic, instant, and free of network or model
 * cost. Callers own the keyword list (user-configurable).
 */

/** Default flag list used when the user has not configured their own. */
export const DEFAULT_KEYWORDS: string[] = [
  "action item",
  "follow up",
  "pricing",
  "blocker",
];

/** Characters that carry meaning inside a RegExp and must be neutralised. */
const REGEX_METACHARACTERS = /[.*+?^${}()|[\]\\]/g;

/**
 * Escapes a string so it is matched literally inside a RegExp. Keyword lists
 * are user-supplied input, so they are never interpolated raw into a pattern.
 */
function escapeForRegExp(value: string): string {
  return value.replace(REGEX_METACHARACTERS, "\\$&");
}

/**
 * Builds a whole-word/phrase matcher for one or more literal keywords.
 *
 * THE single definition of "what counts as a keyword match". Exported because
 * matching and *marking* are two passes over the same rule: `matchKeywords`
 * answers "which keywords are present", while the timeline additionally needs
 * "where" (a global pass, to wrap the hits in `<mark>`). When the rule lived in
 * two places the marker could highlight a substring the flag itself had not
 * matched on; there is now one pattern and one place to change it.
 *
 * `\b` is unusable here because it is defined relative to BOTH sides of a
 * position, so a keyword that begins or ends with a non-word character (e.g.
 * `"q4 (budget)"`) inverts the assertion and fails to match at all. The
 * lookarounds below constrain only the TEXT's adjacent character, so they are
 * applied unconditionally on both sides regardless of the keyword's own edge
 * characters: `"q4 (budget)"` matches in `"our q4 (budget) plan"` but not in
 * `"our q4 (budget)ary plan"`.
 *
 * Callers order the alternatives; the pattern preserves that order, so a caller
 * that needs `"action item"` to win over `"action"` sorts longest-first before
 * calling. Returns `null` when nothing usable is left — an empty alternation
 * would match the empty string at every position.
 *
 * @param keywords Literal keywords; regex metacharacters are escaped.
 * @param flags    RegExp flags. `"i"` (the default) tests presence; add `"g"` to
 *                 walk every occurrence.
 */
export function buildKeywordPattern(
  keywords: string[],
  flags = "i",
): RegExp | null {
  const alternatives = keywords
    .filter((keyword) => typeof keyword === "string" && keyword !== "")
    .map(escapeForRegExp);

  if (alternatives.length === 0) return null;

  return new RegExp(`(?<!\\w)(?:${alternatives.join("|")})(?!\\w)`, flags);
}

/**
 * Returns the subset of `keywords` present in `text`.
 *
 * Matching is case-insensitive, literal (regex metacharacters are escaped) and
 * bounded to whole words/phrases, so `"blocker"` matches `"a blocker."` but not
 * `"blockers ahead"`. Results preserve the order of the `keywords` array;
 * blank entries are ignored and duplicates are reported once.
 */
export function matchKeywords(text: string, keywords: string[]): string[] {
  if (typeof text !== "string" || text.trim() === "") return [];
  if (!Array.isArray(keywords) || keywords.length === 0) return [];

  const matched: string[] = [];
  const seen = new Set<string>();

  for (const keyword of keywords) {
    if (typeof keyword !== "string") continue;

    const trimmed = keyword.trim();
    if (trimmed === "") continue;

    const dedupeKey = trimmed.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    if (buildKeywordPattern([trimmed])?.test(text) === true) {
      matched.push(keyword);
    }
  }

  return matched;
}
