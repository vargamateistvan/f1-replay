import { describe, expect, it } from "vitest";
import type { Lap, Overtake, Pit, Position } from "@/api/types";
import { buildDriverTimeIndex } from "@/utils/driverTimeIndex";
import { buildPositionHistory, type PositionHistoryOptions } from "./positionHistory";

const date = (seconds: number) => new Date(seconds * 1000).toISOString();
const lap = (number: number, duration: number | null = 60): Lap => ({
  driver_number: 16, lap_number: number, date_start: date((number - 1) * 60),
  lap_duration: duration, is_pit_out_lap: false, meeting_key: 1, session_key: 1,
  duration_sector_1: null, duration_sector_2: null, duration_sector_3: null,
  segments_sector_1: null, segments_sector_2: null, segments_sector_3: null,
  i1_speed: null, i2_speed: null, st_speed: null,
});
const position = (seconds: number, rank: number): Position => ({
  date: date(seconds), driver_number: 16, position: rank, meeting_key: 1, session_key: 1,
});
const pass = (seconds: number, overtaking = 16, overtaken = 1): Overtake => ({
  date: date(seconds), overtaking_driver_number: overtaking, overtaken_driver_number: overtaken,
  position: 2, meeting_key: 1, session_key: 1,
});
const pit = (seconds: number, driver = 16): Pit => ({
  date: date(seconds), driver_number: driver, lap_number: 2,
  lane_duration: 22, stop_duration: 2, pit_duration: null, meeting_key: 1, session_key: 1,
});
function history(
  positions: Position[],
  options: Partial<PositionHistoryOptions> = {},
) {
  return buildPositionHistory({
    driverNumber: 16,
    laps: buildDriverTimeIndex([lap(1), lap(2), lap(3)], (l) => Date.parse(l.date_start!)).get(16),
    positions: buildDriverTimeIndex(positions, (p) => Date.parse(p.date)).get(16),
    gridPosition: 5, pits: [], overtakes: [], cutoffUtcMs: 120_000,
    ...options,
  });
}

describe("buildPositionHistory", () => {
  it("shows grid, current and completed-lap positions with gains/losses and net change", () => {
    const result = history([
      position(130, 1), position(60, 3), position(0, 5), position(110, 4),
    ]);
    expect(result).toMatchObject({
      startPosition: 5, startLabel: "Started", currentPosition: 4,
      rows: [
        { lap: 2, position: 4, change: -1, net: 1 },
        { lap: 1, position: 3, change: 2, net: 2 },
      ],
    });
    expect(history([position(0, 5), position(60, 3)], { cutoffUtcMs: 59_999 }).rows).toEqual([]);
    expect(history([position(0, 5), position(60, 3)], { cutoffUtcMs: 60_000 }).rows)
      .toMatchObject([{ lap: 1, position: 3, change: 2 }]);
  });

  it("uses only a visible first-recorded position when the grid is unavailable", () => {
    expect(history([position(10, 7), position(80, 6)], { gridPosition: null }))
      .toMatchObject({ startLabel: "First recorded", startPosition: 7, currentPosition: 6 });
    const futureOnly = history([position(130, 1)], { gridPosition: null });
    expect(futureOnly.startPosition).toBeNull();
    expect(futureOnly.currentPosition).toBeNull();
    expect(futureOnly.rows.every((row) =>
      row.position === null && row.change === null && row.net === null,
    )).toBe(true);
  });

  it("keeps unchanged sparse positions, but does not compare across missing laps", () => {
    const result = history([position(0, 5), position(130, 2)], {
      cutoffUtcMs: 240_000,
      laps: buildDriverTimeIndex([lap(1, null), lap(2), lap(4)], (l) => Date.parse(l.date_start!)).get(16),
    });
    expect(result.rows).toMatchObject([
      { lap: 4, position: 2, change: null, net: 3 },
      { lap: 2, position: 5, change: 0, net: 0 },
      { lap: 1, position: 5, change: 0, net: 0 },
    ]);
  });

  it("annotates only this driver's elapsed lap events, without duplicating boundary events", () => {
    const result = history([position(0, 5)], {
      pits: [pit(60), pit(90, 1), pit(150)],
      overtakes: [pass(110, 1, 16), pass(30), pass(100, 4, 1), pass(150)],
    });
    expect(result.rows.map((row) => row.events.map(({ kind, driverNumber }) => ({ kind, driverNumber }))))
      .toEqual([
        [{ kind: "passed", driverNumber: 1 }],
        [{ kind: "overtook", driverNumber: 1 }, { kind: "pit", driverNumber: null }],
      ]);
    expect(history([], { laps: undefined }).rows).toEqual([]);
  });
});
