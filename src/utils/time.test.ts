import { describe, expect, it } from "vitest";
import { formatTimeSeconds } from "./time";

describe("formatTimeSeconds", () => {
  it.each([
    [83.123, "1:23:123"],
    [23.123, "23:123"],
    [3.234, "3:234"],
    [0.123, "0:123"],
    [8.007, "8:007"],
    [59.9996, "1:00:000"],
  ])("formats %s seconds as %s", (seconds, expected) => {
    expect(formatTimeSeconds(seconds)).toBe(expected);
  });

  it("returns null for missing or non-finite times", () => {
    expect(formatTimeSeconds(null)).toBeNull();
    expect(formatTimeSeconds(Number.NaN)).toBeNull();
    expect(formatTimeSeconds(Number.POSITIVE_INFINITY)).toBeNull();
  });
});
