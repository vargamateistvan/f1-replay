import { useMemo, type ReactNode } from "react";
import type { Driver } from "@/api/types";
import { useSettings } from "@/stores/settings";
import { buildPositionHistory, type PositionHistoryOptions } from "./positionHistory";
import { TimingHistoryPopover } from "./TimingHistoryPopover";

type HistoryProps = PositionHistoryOptions & { drivers: Driver[] };

function PlacesChange({ value }: { value: number | null }) {
  return (
    <span className={value === null || value === 0 ? "text-muted" : value > 0 ? "text-green-fg" : "text-red-fg"}>
      {value === null ? "—" : `${value > 0 ? "+" : ""}${value}`}
    </span>
  );
}

function HistoryTable({
  drivers, driverNumber, laps, positions, gridPosition, pits, overtakes, cutoffUtcMs,
}: HistoryProps) {
  const history = useMemo(() => buildPositionHistory({
    driverNumber, laps, positions, gridPosition, pits, overtakes, cutoffUtcMs,
  }), [driverNumber, laps, positions, gridPosition, pits, overtakes, cutoffUtcMs]);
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
            <thead className="sticky top-0 bg-surface text-tiny uppercase text-muted">
              <tr>
                <th scope="col" className="px-2 py-2 text-left">Lap</th>
                <th scope="col" className="px-2 py-2 text-right">Pos</th>
                <th scope="col" className="px-2 py-2 text-right">Change</th>
                <th scope="col" className="px-2 py-2 text-right">Net</th>
                <th scope="col" className="px-2 py-2 text-left">Events</th>
              </tr>
            </thead>
            <tbody>
              {changedRows.map((row) => (
                <tr key={row.lap} className="border-t border-panel">
                  <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-normal">Lap {row.lap}</th>
                  <td className="px-2 py-2 text-right">{row.position === null ? "—" : `P${row.position}`}</td>
                  <td className="px-2 py-2 text-right"><PlacesChange value={row.change} /></td>
                  <td className="px-2 py-2 text-right"><PlacesChange value={row.net} /></td>
                  <td className="px-2 py-2 font-sans text-tiny text-muted">
                    {row.events.length === 0 ? "—" : row.events.map((event, index) => (
                      <div key={index}>
                        {event.kind === "pit" ? "Pit stop"
                          : `${event.kind === "overtook" ? "Overtook" : "Passed by"} ${driverName(event.driverNumber)}`}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

export function DriverPositionHistory({
  enabled, children, ...props
}: HistoryProps & { enabled: boolean; children: ReactNode }) {
  const historyEnabled = useSettings((state) => state.timingPositionHistoryEnabled);
  const identity = props.drivers.find((driver) => driver.driver_number === props.driverNumber)?.name_acronym
    ?? String(props.driverNumber);
  return (
    <TimingHistoryPopover
      alignStart
      enabled={enabled && historyEnabled}
      title="Position history"
      identity={identity}
      triggerLabel={`Position change for ${identity}: show lap history`}
      dialogLabel={`Position history for ${identity}`}
      closeLabel="Close position history"
      content={<HistoryTable {...props} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
