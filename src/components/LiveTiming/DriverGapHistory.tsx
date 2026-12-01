import { useMemo, type ReactNode } from "react";
import type { Driver, Interval, Lap, Pit, Position, RaceControl } from "@/api/types";
import type { DriverTimeIndex, DriverTimeSeries } from "@/utils/driverTimeIndex";
import { parseIntervalSeconds } from "@/utils/intervals";
import { teamColor } from "@/utils/color";
import { useSettings } from "@/stores/settings";
import { buildGapHistory, type GapHistoryMode } from "./gapHistory";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { GapHistoryChart } from "./GapHistoryChart";
import { TimingHistoryLapGroup } from "./TimingHistoryLapGroup";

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
        <thead className="bg-surface text-tiny uppercase text-muted">
          <tr>
            <th scope="col" className="px-3 py-2 text-left">{mode === "gap" ? "Leader" : "Ahead"}</th>
            <th scope="col" className="px-3 py-2 text-right">{mode === "gap" ? "Gap" : "Interval"}</th>
            <th scope="col" className="px-3 py-2 text-right">Change</th>
          </tr>
        </thead>
        {rows.map(({ lap, value, reference, change }) => {
          const seconds = parseIntervalSeconds(value);
          const driver = drivers.find((driver) => driver.driver_number === reference);
          return (
            <TimingHistoryLapGroup key={lap} lap={lap} columns={3}>
              <tr className="border-t border-panel">
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-1">
                    {reference !== null && (
                      <span
                        aria-hidden="true"
                        className="h-3 w-[2px] shrink-0 rounded-sm"
                        style={{ background: teamColor(driver?.team_colour) }}
                      />
                    )}
                    <span className="font-sans font-bold uppercase tracking-wider">
                      {driver?.name_acronym ?? reference ?? "—"}
                    </span>
                  </span>
                </td>
                <td className="px-3 py-2 text-right">
                  {seconds === null ? value ?? "—"
                    : seconds === 0 && mode === "gap" ? "LEAD" : `+${seconds.toFixed(3)}`}
                </td>
                <td className={`px-3 py-2 text-right ${change === null || change === 0 ? "text-muted" : change < 0 ? "text-green-fg" : "text-red-fg"}`}>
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
  const identity = props.drivers.find((driver) => driver.driver_number === props.driverNumber)?.name_acronym
    ?? String(props.driverNumber);
  const label = props.mode === "gap" ? "Gap" : "Interval";
  return (
    <TimingHistoryPopover
      alignEnd
      enabled={enabled && historyEnabled}
      title={`${label} history`}
      identity={identity}
      triggerLabel={`${label} for ${identity}: show lap history`}
      dialogLabel={`${label} history for ${identity}`}
      closeLabel={`Close ${label.toLowerCase()} history`}
      content={<HistoryTable {...props} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
