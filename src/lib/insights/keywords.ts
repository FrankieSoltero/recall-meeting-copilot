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
 * Builds a whole-word/phrase matcher for one literal keyword.
 *
 * `\b` is unusable here because it is defined relative to BOTH sides of a
 * position, so a keyword that begins or ends with a non-word character (e.g.
 * `"q4 (budget)"`) inverts the assertion and fails to match at all. The
 * lookarounds below constrain only the TEXT's adjacent character, so they are
 * applied unconditionally on both sides regardless of the keyword's own edge
 * characters: `"q4 (budget)"` matches in `"our q4 (budget) plan"` but not in
 * `"our q4 (budget)ary plan"`.
 */
function buildKeywordPattern(keyword: string): RegExp {
  return new RegExp(`(?<!\\w)${escapeForRegExp(keyword)}(?!\\w)`, "i");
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

    if (buildKeywordPattern(trimmed).test(text)) {
      matched.push(keyword);
    }
  }

  return matched;
}
