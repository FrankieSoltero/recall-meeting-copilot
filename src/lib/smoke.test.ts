import { describe, expect, it } from "vitest";

// Smoke test proving the vitest harness is wired up. Replaced by real specs.
describe("test harness", () => {
  it("runs a passing test", () => {
    expect(1 + 1).toBe(2);
  });
});
