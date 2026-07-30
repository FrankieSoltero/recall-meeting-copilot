import { describe, expect, it } from "vitest";

import { DEFAULT_KEYWORDS, matchKeywords } from "./keywords";

describe("DEFAULT_KEYWORDS", () => {
  it("is the agreed default flag list", () => {
    expect(DEFAULT_KEYWORDS).toEqual([
      "action item",
      "follow up",
      "pricing",
      "blocker",
    ]);
  });
});

describe("matchKeywords", () => {
  it("matches a multi-word phrase case-insensitively", () => {
    expect(matchKeywords("One Action Item for you", DEFAULT_KEYWORDS)).toEqual([
      "action item",
    ]);
  });

  it("respects word boundaries", () => {
    expect(matchKeywords("blockers ahead", ["blocker"])).toEqual([]);
    expect(matchKeywords("that is a blocker.", ["blocker"])).toEqual([
      "blocker",
    ]);
  });

  it("returns every match in `keywords` array order", () => {
    const text = "Blocker: we need pricing before the action item lands";

    expect(matchKeywords(text, DEFAULT_KEYWORDS)).toEqual([
      "action item",
      "pricing",
      "blocker",
    ]);
    expect(matchKeywords(text, ["pricing", "blocker"])).toEqual([
      "pricing",
      "blocker",
    ]);
  });

  it("treats regex metacharacters as literals", () => {
    expect(matchKeywords("our q4 (budget) plan", ["q4 (budget)"])).toEqual([
      "q4 (budget)",
    ]);
    expect(matchKeywords("our q4 budget plan", ["q4 (budget)"])).toEqual([]);
    expect(matchKeywords("anything at all", [".*"])).toEqual([]);
  });

  it("handles empty and blank inputs", () => {
    expect(matchKeywords("pricing talk", [])).toEqual([]);
    expect(matchKeywords("pricing talk", ["", "   ", "pricing"])).toEqual([
      "pricing",
    ]);
    expect(matchKeywords("", DEFAULT_KEYWORDS)).toEqual([]);
    expect(matchKeywords("   ", DEFAULT_KEYWORDS)).toEqual([]);
  });
});
