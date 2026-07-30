// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_KEYWORDS } from "../lib/insights/keywords";
import type { Utterance } from "../lib/meeting/types";
import { KeywordPanel } from "./KeywordPanel";

const ADA = { id: 1, name: "Ada", isHost: true };
const GRACE = { id: 2, name: "Grace", isHost: false };

function utterance(
  id: string,
  participant: Utterance["participant"],
  text: string,
  start: number,
): Utterance {
  return { id, participant, text, start, end: start + 2 };
}

const UTTERANCES: Utterance[] = [
  utterance("1-0", ADA, "that is a blocker for launch", 0),
  utterance("2-10", GRACE, "let us discuss pricing next week", 10),
  utterance("1-20", ADA, "nothing notable here", 20),
];

describe("KeywordPanel", () => {
  it("seeds the editable tag list from the keywords it is given", () => {
    render(
      <KeywordPanel
        utterances={[]}
        keywords={DEFAULT_KEYWORDS}
        onKeywordsChange={vi.fn()}
      />,
    );

    for (const keyword of DEFAULT_KEYWORDS) {
      expect(screen.getByTestId(`keyword-remove-${keyword}`)).toBeTruthy();
      expect(screen.getByText(keyword)).toBeTruthy();
    }
  });

  it("lists a hit row of keyword, speaker and text per match", () => {
    render(
      <KeywordPanel
        utterances={UTTERANCES}
        keywords={DEFAULT_KEYWORDS}
        onKeywordsChange={vi.fn()}
      />,
    );

    const hits = screen.getAllByTestId("keyword-hit");

    expect(hits).toHaveLength(2);

    expect(hits[0].textContent).toContain("blocker");
    expect(hits[0].textContent).toContain("Ada");
    expect(hits[0].textContent).toContain("that is a blocker for launch");

    expect(hits[1].textContent).toContain("pricing");
    expect(hits[1].textContent).toContain("Grace");
    expect(hits[1].textContent).toContain("let us discuss pricing next week");

    // The non-matching utterance must not produce a row.
    expect(
      hits.some((hit) => (hit.textContent ?? "").includes("nothing notable")),
    ).toBe(false);
  });

  it("reports the extended list when a keyword is added", () => {
    const onKeywordsChange = vi.fn();

    render(
      <KeywordPanel
        utterances={UTTERANCES}
        keywords={["blocker"]}
        onKeywordsChange={onKeywordsChange}
      />,
    );

    fireEvent.change(screen.getByTestId("keyword-input"), {
      target: { value: "  launch  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    expect(onKeywordsChange).toHaveBeenCalledTimes(1);
    expect(onKeywordsChange).toHaveBeenCalledWith(["blocker", "launch"]);
  });

  it("reports the reduced list when a keyword is removed, and hits recompute", () => {
    const onKeywordsChange = vi.fn();

    const { rerender } = render(
      <KeywordPanel
        utterances={UTTERANCES}
        keywords={["blocker", "pricing"]}
        onKeywordsChange={onKeywordsChange}
      />,
    );

    expect(screen.getAllByTestId("keyword-hit")).toHaveLength(2);

    fireEvent.click(screen.getByTestId("keyword-remove-blocker"));

    expect(onKeywordsChange).toHaveBeenCalledTimes(1);
    expect(onKeywordsChange).toHaveBeenCalledWith(["pricing"]);

    // The panel is controlled: the parent's new list drives the recompute.
    rerender(
      <KeywordPanel
        utterances={UTTERANCES}
        keywords={["pricing"]}
        onKeywordsChange={onKeywordsChange}
      />,
    );

    const hits = screen.getAllByTestId("keyword-hit");

    expect(hits).toHaveLength(1);
    expect(hits[0].textContent).toContain("pricing");
    expect(screen.queryByTestId("keyword-remove-blocker")).toBeNull();
  });
});
