import { useMemo, type ReactNode } from "react";
import { lapStartSessionMsByLap } from "./timingHistoryJump";
import { TIMING_HISTORY_JUMP_HEAD_CELL, TimingHistoryJumpCell } from "./TimingHistoryJumpCell";
import type { Driver, Interval, Lap, Pit, Position, RaceControl } from "@/api/types";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";
import { parseIntervalSeconds } from "@/utils/intervals";
import { TrackerDriverLabel } from "@/components/RaceChart/TrackerDriverLabel";
import { useSettings } from "@/stores/settings";
import type { TimingHistoryCellPad } from "@/constants";
import { buildGapHistory, type GapHistoryMode, type GapHistoryRow } from "./gapHistory";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { GapHistoryChart } from "./GapHistoryChart";
import { TimingHistoryLapGroup } from "./TimingHistoryLapGroup";
import {
  COMMENTARY_GROUP_HEADER_CLASS,
} from "@/components/CommentaryPanels/commentaryList";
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
  const { driverNumber, mode, laps, intervals, positions, cutoffUtcMs, drivers, sessionStartMs } = props;
  const rows = useMemo(
    () => buildGapHistory(driverNumber, mode, laps, intervals, positions, cutoffUtcMs),
    [driverNumber, mode, laps, intervals, positions, cutoffUtcMs],
  );
  const lapStarts = useMemo(
    () => lapStartSessionMsByLap(laps, sessionStartMs),
    [laps, sessionStartMs],
  );
  if (rows.length === 0) {
    return <p className="px-3 pb-3 text-small text-muted">No completed lap history yet.</p>;
  }
  const chart = (chartRows: readonly GapHistoryRow[], scope?: string) => (
    <GapHistoryChart
      rows={chartRows}
      laps={laps}
      pits={props.pits}
      raceControl={props.raceControl}
      driverNumber={driverNumber}
      sessionStartMs={props.sessionStartMs}
      cutoffUtcMs={cutoffUtcMs}
      mode={mode}
      scope={scope}
    />
  );
  return (
    <>
      {chart(rows)}
      <p className="px-3 pb-2 font-sans text-small text-muted">
        {mode === "interval"
          ? "Full interval trend above, then each stretch behind one car. Change compares consecutive laps against that same car."
          : "Latest reported value at each completed lap. Change compares consecutive laps against the same car."}
      </p>
      <table className="w-full font-mono text-small tabular-nums text-fg">
        <thead className={TRACKER_HISTORY_HEAD}>
          <tr>
            {mode === "gap" && (
              <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-left`}>Leader</th>
            )}
            {mode === "interval" && (
              <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-left`}>Lap</th>
            )}
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>{mode === "gap" ? "Gap" : "Interval"}</th>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>Change</th>
            <th scope="col" className={TIMING_HISTORY_JUMP_HEAD_CELL}>
              <span className="sr-only">Jump</span>
            </th>
          </tr>
        </thead>
        {mode === "gap"
          ? rows.map((row) => (
            <TimingHistoryLapGroup key={row.lap} lap={row.lap} columns={4}>
              {gapRow(row, drivers, mode, lapStarts)}
            </TimingHistoryLapGroup>
          ))
          : groupByCarAhead(rows).map((group) => {
            const driver = drivers.find((entry) => entry.driver_number === group.reference);
            const name = group.reference === null
              ? "Unknown ahead"
              : driver?.name_acronym ?? String(group.reference);
            return (
              <tbody key={`${group.reference ?? "none"}-${group.rows[0]?.lap}`} aria-label={name}>
                <tr>
                  <th scope="rowgroup" colSpan={4} className="sticky top-0 z-10 bg-track p-0 text-left">
                    <div className={`${COMMENTARY_GROUP_HEADER_CLASS} font-sans normal-case tracking-normal`}>
                      {group.reference === null
                        ? <span className="text-muted">—</span>
                        : <TrackerDriverLabel driver={driver} driverNumber={group.reference} />}
                    </div>
                  </th>
                </tr>
                <tr>
                  <td colSpan={4} className="p-0 pt-2">
                    {chart(group.rows, group.reference === null ? "unknown car" : name)}
                  </td>
                </tr>
                {group.rows.map((row) => gapRow(row, drivers, mode, lapStarts))}
              </tbody>
            );
          })}
      </table>
    </>
  );
}

function groupByCarAhead(rows: readonly GapHistoryRow[]) {
  const groups: { reference: number | null; rows: GapHistoryRow[] }[] = [];
  for (const row of rows) {
    const current = groups.at(-1);
    if (current && current.reference === row.reference) current.rows.push(row);
    else groups.push({ reference: row.reference, rows: [row] });
  }
  return groups;
}

function gapRow(
  row: GapHistoryRow,
  drivers: Driver[],
  mode: GapHistoryMode,
  lapStarts: ReadonlyMap<number, number>,
) {
  const seconds = parseIntervalSeconds(row.value);
  const driver = drivers.find((entry) => entry.driver_number === row.reference);
  return (
    <tr key={row.lap} className={TRACKER_HISTORY_ROW}>
      <td className={TRACKER_HISTORY_CELL}>
        {mode === "interval"
          ? `Lap ${row.lap}`
          : row.reference === null
            ? <span className="text-muted">—</span>
            : <TrackerDriverLabel driver={driver} driverNumber={row.reference} />}
      </td>
      <td className={`${TRACKER_HISTORY_CELL} text-right`}>
        {seconds === null ? row.value ?? "—"
          : seconds === 0 && mode === "gap" ? "LEAD" : `+${seconds.toFixed(3)}`}
      </td>
      <td className={`${TRACKER_HISTORY_CELL} text-right ${row.change === null || row.change === 0 ? "text-muted" : row.change < 0 ? "text-green-fg" : "text-red-fg"}`}>
        {row.change === null ? "—" : `${row.change > 0 ? "+" : ""}${row.change.toFixed(3)}`}
      </td>
      <TimingHistoryJumpCell
        ms={lapStarts.get(row.lap)}
        label={`lap ${row.lap} ${mode}`}
      />
    </tr>
  );
}

export function DriverGapHistory({
  enabled,
  cellPad = "gap",
  children,
  ...props
}: HistoryProps & { enabled: boolean; cellPad?: TimingHistoryCellPad; children: ReactNode }) {
  const historyEnabled = useSettings((state) => state.timingGapHistoryEnabled);
  const driver = props.drivers.find((entry) => entry.driver_number === props.driverNumber);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  const label = props.mode === "gap" ? "Gap" : "Interval";
  return (
    <TimingHistoryPopover
      alignEnd
      cellPad={cellPad}
      enabled={enabled && historyEnabled}
      title={`${label} history`}
      identity={identity}
      driver={driver}
      triggerLabel={`${label} for ${identity}: show lap history`}
      dialogLabel={`${label} history for ${identity}`}
      closeLabel={`Close ${label.toLowerCase()} history`}
      chartToggle
      content={<HistoryTable {...props} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
