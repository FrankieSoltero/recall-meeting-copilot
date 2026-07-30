import { describe, expect, it } from "vitest";

import { speakerColorIndex, speakerColorVar } from "./speaker-color";

describe("speakerColorIndex", () => {
  it("cycles through the three brand slots", () => {
    expect(speakerColorIndex(1)).toBe(1);
    expect(speakerColorIndex(2)).toBe(2);
    expect(speakerColorIndex(3)).toBe(3);
    expect(speakerColorIndex(4)).toBe(1);
  });

  it("assigns 0 to the first slot", () => {
    expect(speakerColorIndex(0)).toBe(3);
  });

  it("is stable across repeated calls for the same participant", () => {
    const first = speakerColorIndex(17);
    expect(speakerColorIndex(17)).toBe(first);
    expect(speakerColorIndex(17)).toBe(first);
  });

  it("only ever returns 1, 2 or 3", () => {
    for (let id = -50; id <= 200; id += 1) {
      expect([1, 2, 3]).toContain(speakerColorIndex(id));
    }
  });

  it("handles negative ids without escaping the three slots", () => {
    expect([1, 2, 3]).toContain(speakerColorIndex(-1));
    expect([1, 2, 3]).toContain(speakerColorIndex(-7));
  });

  it("handles non-integer and non-finite ids deterministically", () => {
    expect([1, 2, 3]).toContain(speakerColorIndex(2.7));
    expect([1, 2, 3]).toContain(speakerColorIndex(Number.NaN));
    expect([1, 2, 3]).toContain(speakerColorIndex(Number.POSITIVE_INFINITY));
    expect(speakerColorIndex(Number.NaN)).toBe(speakerColorIndex(Number.NaN));
  });

  it("gives three consecutive participants three distinct colors", () => {
    const colors = new Set([
      speakerColorIndex(101),
      speakerColorIndex(102),
      speakerColorIndex(103),
    ]);
    expect(colors.size).toBe(3);
  });
});

describe("speakerColorVar", () => {
  it("returns the CSS custom property for the assigned slot", () => {
    expect(speakerColorVar(1)).toBe("var(--color-speaker-1)");
    expect(speakerColorVar(2)).toBe("var(--color-speaker-2)");
    expect(speakerColorVar(3)).toBe("var(--color-speaker-3)");
  });

  it("wraps in step with speakerColorIndex", () => {
    expect(speakerColorVar(4)).toBe("var(--color-speaker-1)");
    for (const id of [0, 5, 42, -3]) {
      expect(speakerColorVar(id)).toBe(
        `var(--color-speaker-${speakerColorIndex(id)})`,
      );
    }
  });

  it("is stable across repeated calls", () => {
    expect(speakerColorVar(17)).toBe(speakerColorVar(17));
  });
});
