import { describe, expect, it } from "vitest";
import { mapStatusNotificationMs } from "./mapStatusNotification";

describe("mapStatusNotificationMs", () => {
  it("scales the base duration by playback speed", () => {
    expect(mapStatusNotificationMs(5_000, 1)).toBe(5_000);
    expect(mapStatusNotificationMs(5_000, 4)).toBe(20_000);
    expect(mapStatusNotificationMs(5_000, 16)).toBe(80_000);
  });

  it("falls back to 1x for unknown speeds", () => {
    expect(mapStatusNotificationMs(5_000, 3)).toBe(5_000);
  });
});