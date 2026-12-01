import { useMemo, type ReactNode } from "react";
import type { Driver } from "@/api/types";
import { useSettings } from "@/stores/settings";
import { formatTimeSeconds } from "@/utils/time";
import { buildDriverLapHistory } from "./lapHistory";
import { CompoundRing } from "./TyreBadge";
import { TimingHistoryPopover } from "./TimingHistoryPopover";

type HistoryProps = Parameters<typeof buildDriverLapHistory>[0];

function LapHistoryTable({
  driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs,
}: HistoryProps) {
  const rows = useMemo(() => buildDriverLapHistory({
    driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs,
  }), [driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs]);
  if (rows.length === 0) {
    return <p className="px-3 pb-3 font-sans text-small text-muted">No completed lap history yet.</p>;
  }
  const best = rows.find((row) => row.personalBest);
  return (
    <>
      <div className="px-3 pb-2 font-sans text-small font-normal text-muted">
        <p>Completed session laps. PB highlights the fastest valid lap; tyre age is at lap start.</p>
        {best && (
          <p className="mt-1 font-mono text-green-fg">
            Session PB {formatTimeSeconds(best.seconds)} · Lap {best.lap}
          </p>
        )}
      </div>
      <table className="w-full font-mono text-small font-normal tabular-nums text-fg">
        <thead className="sticky top-0 bg-surface text-tiny uppercase text-muted">
          <tr>
            <th scope="col" className="px-2 py-2 text-left">Lap</th>
            <th scope="col" className="px-2 py-2 text-right">Time</th>
            <th scope="col" className="px-2 py-2 text-right">Δ PB</th>
            <th scope="col" className="px-2 py-2 text-left">Tyres</th>
            <th scope="col" className="px-2 py-2 text-left">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const tyreLabel = row.tyre
              ? `${row.tyre.compound}, ${row.tyre.age} lap${row.tyre.age === 1 ? "" : "s"} old at lap start`
              : undefined;
            return (
              <tr key={row.lap} className={`border-t border-panel ${row.personalBest ? "bg-green-tint" : ""}`}>
                <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-normal">Lap {row.lap}</th>
                <td className={`whitespace-nowrap px-2 py-2 text-right ${row.deleted ? "text-muted line-through" : row.personalBest ? "text-green-fg" : ""}`}>
                  {formatTimeSeconds(row.seconds) ?? "—"}
                </td>
                <td className="px-2 py-2 text-right text-muted">
                  {row.delta === null ? "—" : row.delta === 0 ? "0.000" : `+${row.delta.toFixed(3)}`}
                </td>
                <td className="px-2 py-2">
                  {row.tyre ? (
                    <span className="inline-flex items-center gap-1" aria-label={tyreLabel} title={tyreLabel}>
                      <CompoundRing compound={row.tyre.compound} size="sm" />
                      <span>{row.tyre.age}L</span>
                    </span>
                  ) : <span className="text-muted">—</span>}
                </td>
                <td className="px-2 py-2 font-sans text-tiny">
                  {row.deleted ? <span className="text-red-fg">Deleted</span>
                    : row.outLap ? <span className="text-muted">Out lap</span>
                    : row.personalBest ? <span className="font-bold text-green-fg">PB</span> : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

export function DriverLapHistory({
  driver, mode, children, ...props
}: HistoryProps & { driver?: Driver; mode: "best" | "last"; children: ReactNode }) {
  const enabled = useSettings((state) => state.timingLapHistoryEnabled);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  const label = mode === "best" ? "Best lap" : "Last lap";
  return (
    <TimingHistoryPopover
      alignEnd
      enabled={enabled}
      title="Lap history"
      identity={identity}
      triggerLabel={`${label} for ${identity}: show lap history`}
      dialogLabel={`Lap history for ${identity}`}
      closeLabel="Close lap history"
      content={<LapHistoryTable {...props} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
