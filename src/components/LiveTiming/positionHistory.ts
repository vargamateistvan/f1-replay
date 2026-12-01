import type { Lap, Overtake, Pit, Position } from "@/api/types";
import type { DriverTimeSeries } from "@/utils/driverTimeIndex";
import { upperBoundByValue } from "@/utils/sortedTime";
import { completedLapWindows } from "./lapHistory";

export interface PositionHistoryOptions {
  driverNumber: number;
  laps: DriverTimeSeries<Lap> | undefined;
  positions: DriverTimeSeries<Position> | undefined;
  gridPosition: number | null;
  pits: readonly Pit[];
  overtakes: readonly Overtake[];
  cutoffUtcMs: number;
}

interface PositionHistoryEvent {
  ms: number;
  kind: "pit" | "overtook" | "passed";
  driverNumber: number | null;
}

export function buildPositionHistory({
  driverNumber, laps, positions, gridPosition, pits, overtakes, cutoffUtcMs,
}: PositionHistoryOptions) {
  const positionAt = (ms: number) => {
    if (!positions) return null;
    const index = upperBoundByValue(positions.ms, ms, (value) => value) - 1;
    const position = positions.items[index]?.position;
    return position !== undefined && position > 0 ? position : null;
  };
  const hasGrid = gridPosition !== null && gridPosition > 0;
  const firstMs = positions?.ms[0];
  const startPosition = hasGrid ? gridPosition
    : firstMs !== undefined && firstMs <= cutoffUtcMs ? positionAt(firstMs) : null;
  const events: PositionHistoryEvent[] = [
    ...pits.filter((pit) => pit.driver_number === driverNumber).map((pit) => ({
      ms: Date.parse(pit.date), kind: "pit" as const, driverNumber: null,
    })),
    ...overtakes.filter((pass) =>
      pass.overtaking_driver_number === driverNumber || pass.overtaken_driver_number === driverNumber,
    ).map((pass) => ({
      ms: Date.parse(pass.date),
      kind: pass.overtaking_driver_number === driverNumber ? "overtook" as const : "passed" as const,
      driverNumber: pass.overtaking_driver_number === driverNumber
        ? pass.overtaken_driver_number : pass.overtaking_driver_number,
    })),
  ].filter((event) => Number.isFinite(event.ms) && event.ms <= cutoffUtcMs)
    .sort((a, b) => a.ms - b.ms);

  let previous: { lap: number; position: number | null } | undefined;
  const rows = completedLapWindows(laps, cutoffUtcMs).map(({ lap, start, end }) => {
    const position = positionAt(end);
    const before = lap === 1 ? startPosition
      : previous?.lap === lap - 1 ? previous.position : null;
    const from = upperBoundByValue(events, start, (event) => event.ms);
    const to = upperBoundByValue(events, end, (event) => event.ms);
    previous = { lap, position };
    return {
      lap,
      position,
      change: before !== null && position !== null ? before - position : null,
      net: startPosition !== null && position !== null ? startPosition - position : null,
      events: events.slice(from, to),
    };
  }).reverse();
  return {
    startPosition,
    startLabel: hasGrid ? "Started" : "First recorded",
    currentPosition: positionAt(cutoffUtcMs),
    rows,
  };
}
