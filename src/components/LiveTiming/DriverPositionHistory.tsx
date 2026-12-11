import { useMemo, type ReactNode } from "react";
import { lapStartSessionMsByLap } from "./timingHistoryJump";
import { TIMING_HISTORY_JUMP_HEAD_CELL, TimingHistoryJumpCell } from "./TimingHistoryJumpCell";
import type { Driver } from "@/api/types";
import { useSettings } from "@/stores/settings";
import type { TimingHistoryCellPad } from "@/constants";
import { buildPositionHistory, type PositionHistoryOptions } from "./positionHistory";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { TimingHistoryLapGroup } from "./TimingHistoryLapGroup";
import {
  TRACKER_HISTORY_CELL,
  TRACKER_HISTORY_HEAD,
  TRACKER_HISTORY_HEAD_CELL,
  TRACKER_HISTORY_ROW,
} from "@/components/RaceChart/trackerTable";

type HistoryProps = PositionHistoryOptions & { drivers: Driver[] };

function PlacesChange({ value }: { value: number | null }) {
  return (
    <span className={value === null || value === 0 ? "text-muted" : value > 0 ? "text-green-fg" : "text-red-fg"}>
      {value === null ? "—" : `${value > 0 ? "+" : ""}${value}`}
    </span>
  );
}

function HistoryTable({
  drivers, driverNumber, laps, positions, gridPosition, pits, overtakes, cutoffUtcMs, sessionStartMs,
}: HistoryProps & { sessionStartMs: number }) {
  const history = useMemo(() => buildPositionHistory({
    driverNumber, laps, positions, gridPosition, pits, overtakes, cutoffUtcMs,
  }), [driverNumber, laps, positions, gridPosition, pits, overtakes, cutoffUtcMs]);
  const lapStarts = useMemo(
    () => lapStartSessionMsByLap(laps, sessionStartMs),
    [laps, sessionStartMs],
  );
  const driverName = (number: number | null) =>
    drivers.find((driver) => driver.driver_number === number)?.name_acronym ?? String(number);
  const net = history.startPosition !== null && history.currentPosition !== null
    ? history.startPosition - history.currentPosition : null;
  const changedRows = history.rows.filter((row) => row.change !== null && row.change !== 0);
  return (
    <>
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-3 pb-2 font-mono text-small tabular-nums text-fg">
        <span>{history.startLabel} {history.startPosition === null ? "—" : `P${history.startPosition}`}</span>
        <span>Now {history.currentPosition === null ? "—" : `P${history.currentPosition}`}</span>
        <span>Net <PlacesChange value={net} /></span>
      </div>
      {history.rows.length === 0 ? (
        <p className="px-3 pb-3 font-sans text-small text-muted">No completed lap history yet.</p>
      ) : changedRows.length === 0 ? (
        <p className="px-3 pb-3 font-sans text-small text-muted">No recorded position changes in completed laps.</p>
      ) : (
        <>
          <p className="px-3 pb-2 font-sans text-small text-muted">
            Only laps with a position gain or loss. Positive changes mean places gained; events are reported passes and pit stops.
          </p>
          <table className="w-full font-mono text-small tabular-nums text-fg">
            <thead className={TRACKER_HISTORY_HEAD}>
              <tr>
                <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>Pos</th>
                <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>Change</th>
                <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>Net</th>
                <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-left`}>Events</th>
                <th scope="col" className={TIMING_HISTORY_JUMP_HEAD_CELL}>
                  <span className="sr-only">Jump</span>
                </th>
              </tr>
            </thead>
            {changedRows.map((row) => (
              <TimingHistoryLapGroup key={row.lap} lap={row.lap} columns={5}>
                <tr className={TRACKER_HISTORY_ROW}>
                  <td className={`${TRACKER_HISTORY_CELL} text-right`}>{row.position === null ? "—" : `P${row.position}`}</td>
                  <td className={`${TRACKER_HISTORY_CELL} text-right`}><PlacesChange value={row.change} /></td>
                  <td className={`${TRACKER_HISTORY_CELL} text-right`}><PlacesChange value={row.net} /></td>
                  <td className={`${TRACKER_HISTORY_CELL} font-sans text-tiny text-muted`}>
                    {row.events.length === 0 ? "—" : row.events.map((event, index) => (
                      <div key={index}>
                        {event.kind === "pit" ? "Pit stop"
                          : `${event.kind === "overtook" ? "Overtook" : "Passed by"} ${driverName(event.driverNumber)}`}
                      </div>
                    ))}
                  </td>
                  <TimingHistoryJumpCell ms={lapStarts.get(row.lap)} label={`lap ${row.lap} position change`} />
                </tr>
              </TimingHistoryLapGroup>
            ))}
          </table>
        </>
      )}
    </>
  );
}

export function DriverPositionHistory({
  enabled, sessionStartMs, cellPad, children, ...props
}: HistoryProps & {
  enabled: boolean;
  sessionStartMs: number;
  cellPad?: TimingHistoryCellPad;
  children: ReactNode;
}) {
  const historyEnabled = useSettings((state) => state.timingPositionHistoryEnabled);
  const driver = props.drivers.find((entry) => entry.driver_number === props.driverNumber);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  return (
    <TimingHistoryPopover
      alignStart
      cellPad={cellPad}
      enabled={enabled && historyEnabled}
      title="Position history"
      identity={identity}
      driver={driver}
      triggerLabel={`Position change for ${identity}: show lap history`}
      dialogLabel={`Position history for ${identity}`}
      closeLabel="Close position history"
      content={<HistoryTable {...props} sessionStartMs={sessionStartMs} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
