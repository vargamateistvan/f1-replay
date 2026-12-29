import { describe, expect, it } from "vitest";
import { overlayCarOpacity, overlayCarsVisible } from "./carOverlay";

describe("overlayCarsVisible", () => {
  it("keeps overlay cars at follow zoom whether models are on or off", () => {
    expect(overlayCarsVisible()).toBe(true);
    expect(overlayCarOpacity()).toBe(1);
  });
});
