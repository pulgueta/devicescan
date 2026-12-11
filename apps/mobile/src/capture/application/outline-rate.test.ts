import { describe, expect, test } from "bun:test";

import { OUTLINE_RATE_WINDOW_MS, outlineRate } from "./outline-rate";

const sample = (atMs: number, detectMs: number, found = true) => ({ atMs, detectMs, found });

describe("outlineRate", () => {
  test("gives nothing before the first result", () => {
    expect(outlineRate([], 10_000, 0)).toBeUndefined();
  });

  test("counts the results and the outlines in the window each second", () => {
    const now = 10_000;
    const samples = [];
    // 60 results in the window of 3 seconds, of which 45 with an outline.
    for (let i = 0; i < 60; i++) samples.push(sample(now - i * 50, 5, i % 4 !== 0));
    const rate = outlineRate(samples, now, 0);
    expect(OUTLINE_RATE_WINDOW_MS).toBe(3000);
    expect(rate?.resultsPerSecond).toBe(20);
    expect(rate?.outlinesPerSecond).toBe(15);
  });

  test("ignores the results that are older than the window", () => {
    const rate = outlineRate([sample(1_000, 99), sample(9_000, 4), sample(9_500, 6)], 10_000, 0);
    expect(rate?.count).toBe(2);
    expect(rate?.maxDetectMs).toBe(6);
  });

  test("gives the median and the maximum detection time", () => {
    const rate = outlineRate(
      [sample(9_100, 9), sample(9_200, 3), sample(9_300, 5), sample(9_400, 20)],
      10_000,
      0,
    );
    // Median of 3, 5, 9 and 20.
    expect(rate?.medianDetectMs).toBe(7);
    expect(rate?.maxDetectMs).toBe(20);
  });

  test("uses the time since the start of the measure when the window is not full", () => {
    // 10 results in the first 500 ms.
    const samples = Array.from({ length: 10 }, (_, i) => sample(1_000 + i * 50, 4));
    expect(outlineRate(samples, 1_500, 1_000)?.resultsPerSecond).toBe(20);
  });
});
