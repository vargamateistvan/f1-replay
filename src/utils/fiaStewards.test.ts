import { describe, expect, it } from "vitest";
import {
  activeFiaStewardsMessageAt,
  buildFiaStewardsEvents,
  fiaStewardsDisplayMessage,
  isFiaStewardsRaceControlMessage,
} from "./fiaStewards";

describe("fiaStewards", () => {
  it("detects and strips the FIA STEWARDS prefix", () => {
    const raw =
      "FIA STEWARDS: DRIVE THROUGH PENALTY FOR CAR 41 (LIN) - YELLOW FLAG INFRINGEMENT (15:04:49)";
    expect(isFiaStewardsRaceControlMessage(raw)).toBe(true);
    expect(fiaStewardsDisplayMessage(raw)).toBe(
      "DRIVE THROUGH PENALTY FOR CAR 41 (LIN) - YELLOW FLAG INFRINGEMENT (15:04:49)",
    );
  });

  it("ignores unrelated race control messages", () => {
    expect(isFiaStewardsRaceControlMessage("YELLOW FLAG IN SECTOR 2")).toBe(false);
  });

  it("builds session-relative events and picks the active banner", () => {
    const start = Date.parse("2024-01-01T00:00:00.000Z");
    const events = buildFiaStewardsEvents(
      [
        {
          date: new Date(start + 10_000).toISOString(),
          message: "FIA STEWARDS: PENALTY FOR CAR 1",
        },
        {
          date: new Date(start + 20_000).toISOString(),
          message: "FIA STEWARDS: NO FURTHER ACTION",
        },
      ],
      start,
    );
    expect(events).toEqual([
      { ms: 10_000, message: "PENALTY FOR CAR 1" },
      { ms: 20_000, message: "NO FURTHER ACTION" },
    ]);
    expect(activeFiaStewardsMessageAt(events, 12_000, 5_000)).toBe("PENALTY FOR CAR 1");
    expect(activeFiaStewardsMessageAt(events, 22_000, 5_000)).toBe("NO FURTHER ACTION");
    expect(activeFiaStewardsMessageAt(events, 16_000, 5_000)).toBe(null);
  });
});