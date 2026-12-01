import { useMemo } from "react";
import { buildGapHistoryChart, type GapHistoryMode } from "./gapHistory";
import { TimingHistoryChart } from "./TimingHistoryChart";

type Props = Parameters<typeof buildGapHistoryChart>[0] & { mode: GapHistoryMode };

export function GapHistoryChart({ mode, ...props }: Props) {
  const { rows, laps, pits, raceControl, driverNumber, sessionStartMs, cutoffUtcMs } = props;
  const chart = useMemo(() => buildGapHistoryChart({
    rows, laps, pits, raceControl, driverNumber, sessionStartMs, cutoffUtcMs,
  }), [rows, laps, pits, raceControl, driverNumber, sessionStartMs, cutoffUtcMs]);
  return (
    <TimingHistoryChart
      {...chart}
      label={mode === "gap" ? "Gap" : "Interval"}
      firstLap={Math.min(...rows.map((row) => row.lap)) - 1}
      lastLap={Math.max(...rows.map((row) => row.lap))}
    />
  );
}
