import { describe, expect, it } from "vitest";
import type { Interval, Lap, Position } from "@/api/types";
import { buildDriverTimeIndex } from "@/utils/driverTimeIndex";
import { buildGapHistory } from "./gapHistory";

const date = (seconds: number) => new Date(seconds * 1000).toISOString();
const lap = (number: number, duration: number | null = 60): Lap => ({
  driver_number: 16, lap_number: number, date_start: date((number - 1) * 60),
  lap_duration: duration, is_pit_out_lap: false, meeting_key: 1, session_key: 1,
  duration_sector_1: null, duration_sector_2: null, duration_sector_3: null,
  segments_sector_1: null, segments_sector_2: null, segments_sector_3: null,
  i1_speed: null, i2_speed: null, st_speed: null,
});
const interval = (seconds: number, gap: number | string | null): Interval => ({
  date: date(seconds), driver_number: 16, gap_to_leader: gap, interval: gap,
  meeting_key: 1, session_key: 1,
});
const position = (driver: number, rank: number, seconds = 0): Position => ({
  date: date(seconds), driver_number: driver, position: rank, meeting_key: 1, session_key: 1,
});
const positions = buildDriverTimeIndex([position(1, 1), position(16, 2)], (p) => Date.parse(p.date));
function history(laps: Lap[], intervals: Interval[], cutoff = 180_000) {
  return buildGapHistory(
    16, "gap",
    buildDriverTimeIndex(laps, (l) => Date.parse(l.date_start!)).get(16),
    buildDriverTimeIndex(intervals, (i) => Date.parse(i.date)).get(16),
    positions, cutoff,
  );
}

describe("buildGapHistory", () => {
  it("samples completed laps at or before their finish, newest first, without future data", () => {
    const laps = [lap(3), lap(1), lap(2)];
    const intervals = [interval(130, 9), interval(119, "+3.500"), interval(60, 4), interval(30, 5)];
    expect(history(laps, intervals, 120_000)).toEqual([
      { lap: 2, value: "+3.500", reference: 1, change: -0.5 },
      { lap: 1, value: 4, reference: 1, change: null },
    ]);
    expect(history(laps, intervals, 59_999)).toEqual([]);
    expect(history(laps, intervals, 60_000)).toHaveLength(1);
  });

  it("preserves lap deficits and missing samples without carrying old values into later laps", () => {
    expect(history([lap(1), lap(2), lap(3)], [interval(30, "1 LAP"), interval(150, 7)])).toEqual([
      { lap: 3, value: 7, reference: 1, change: null },
      { lap: 2, value: null, reference: null, change: null },
      { lap: 1, value: "1 LAP", reference: 1, change: null },
    ]);
  });

  it("uses the next consecutive lap start for untimed laps, but never invents a finish", () => {
    expect(history([lap(1, null), lap(2, null), lap(4, null)], [interval(50, 2)]))
      .toEqual([{ lap: 1, value: 2, reference: 1, change: null }]);
  });

  it("does not compare intervals against different cars ahead", () => {
    const order = buildDriverTimeIndex([
      position(1, 1), position(16, 2), position(4, 3),
      position(4, 1, 70), position(1, 3, 70),
    ], (p) => Date.parse(p.date));
    const rows = buildGapHistory(
      16, "interval",
      buildDriverTimeIndex([lap(1), lap(2)], (l) => Date.parse(l.date_start!)).get(16),
      buildDriverTimeIndex([interval(50, 2), interval(110, 1)], (i) => Date.parse(i.date)).get(16),
      order, 120_000,
    );
    expect(rows.map(({ reference, change }) => ({ reference, change })))
      .toEqual([{ reference: 4, change: null }, { reference: 1, change: null }]);
  });
});
