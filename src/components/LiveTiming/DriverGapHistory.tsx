import { useMemo, type ReactNode } from "react";
import type { Driver, Interval, Lap, Pit, Position, RaceControl } from "@/api/types";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";
import { parseIntervalSeconds } from "@/utils/intervals";
import { TrackerDriverLabel } from "@/components/RaceChart/TrackerDriverLabel";
import { useSettings } from "@/stores/settings";
import { buildGapHistory, type GapHistoryMode } from "./gapHistory";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { GapHistoryChart } from "./GapHistoryChart";
import { TimingHistoryLapGroup } from "./TimingHistoryLapGroup";
import {
  TRACKER_HISTORY_CELL,
  TRACKER_HISTORY_HEAD,
  TRACKER_HISTORY_HEAD_CELL,
  TRACKER_HISTORY_ROW,
} from "@/components/RaceChart/trackerTable";

interface HistoryProps {
  driverNumber: number;
  drivers: Driver[];
  mode: GapHistoryMode;
  laps: DriverTimeSeries<Lap> | undefined;
  intervals: DriverTimeSeries<Interval> | undefined;
  positions: DriverTimeIndex<Position>;
  pits: readonly Pit[];
  raceControl: readonly RaceControl[];
  sessionStartMs: number;
  cutoffUtcMs: number;
}

function HistoryTable(props: HistoryProps) {
  const { driverNumber, mode, laps, intervals, positions, cutoffUtcMs, drivers } = props;
  const rows = useMemo(
    () => buildGapHistory(driverNumber, mode, laps, intervals, positions, cutoffUtcMs),
    [driverNumber, mode, laps, intervals, positions, cutoffUtcMs],
  );
  if (rows.length === 0) {
    return <p className="px-3 pb-3 text-small text-muted">No completed lap history yet.</p>;
  }
  return (
    <>
      <GapHistoryChart
        rows={rows}
        laps={laps}
        pits={props.pits}
        raceControl={props.raceControl}
        driverNumber={driverNumber}
        sessionStartMs={props.sessionStartMs}
        cutoffUtcMs={cutoffUtcMs}
        mode={mode}
      />
      <p className="px-3 pb-2 font-sans text-small text-muted">
        Latest reported value at each completed lap. Change compares consecutive laps against the same car.
      </p>
      <table className="w-full font-mono text-small tabular-nums text-fg">
        <thead className={TRACKER_HISTORY_HEAD}>
          <tr>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-left`}>{mode === "gap" ? "Leader" : "Ahead"}</th>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>{mode === "gap" ? "Gap" : "Interval"}</th>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>Change</th>
          </tr>
        </thead>
        {rows.map(({ lap, value, reference, change }) => {
          const seconds = parseIntervalSeconds(value);
          const driver = drivers.find((driver) => driver.driver_number === reference);
          return (
            <TimingHistoryLapGroup key={lap} lap={lap} columns={3}>
              <tr className={TRACKER_HISTORY_ROW}>
                <td className={TRACKER_HISTORY_CELL}>
                  {reference === null ? <span className="text-muted">—</span>
                    : <TrackerDriverLabel driver={driver} driverNumber={reference} />}
                </td>
                <td className={`${TRACKER_HISTORY_CELL} text-right`}>
                  {seconds === null ? value ?? "—"
                    : seconds === 0 && mode === "gap" ? "LEAD" : `+${seconds.toFixed(3)}`}
                </td>
                <td className={`${TRACKER_HISTORY_CELL} text-right ${change === null || change === 0 ? "text-muted" : change < 0 ? "text-green-fg" : "text-red-fg"}`}>
                  {change === null ? "—" : `${change > 0 ? "+" : ""}${change.toFixed(3)}`}
                </td>
              </tr>
            </TimingHistoryLapGroup>
          );
        })}
      </table>
    </>
  );
}

export function DriverGapHistory({
  enabled,
  children,
  ...props
}: HistoryProps & { enabled: boolean; children: ReactNode }) {
  const historyEnabled = useSettings((state) => state.timingGapHistoryEnabled);
  const driver = props.drivers.find((entry) => entry.driver_number === props.driverNumber);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  const label = props.mode === "gap" ? "Gap" : "Interval";
  return (
    <TimingHistoryPopover
      alignEnd
      enabled={enabled && historyEnabled}
      title={`${label} history`}
      identity={identity}
      driver={driver}
      triggerLabel={`${label} for ${identity}: show lap history`}
      dialogLabel={`${label} history for ${identity}`}
      closeLabel={`Close ${label.toLowerCase()} history`}
      content={<HistoryTable {...props} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
