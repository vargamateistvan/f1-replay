import { useMemo, useState, type ReactNode } from "react";
import type { Driver } from "@/api/types";
import { Segmented } from "@/components/UI";
import { useSettings } from "@/stores/settings";
import { formatTimeSeconds } from "@/utils/time";
import { buildDriverLapHistory, buildTimingHistorySeries } from "./lapHistory";
import { CompoundRing } from "./TyreBadge";
import { TimingHistoryChart } from "./TimingHistoryChart";
import { TimingHistoryPopover } from "./TimingHistoryPopover";

type HistoryProps = Omit<Parameters<typeof buildDriverLapHistory>[0], "sector"> & { sector: 1 | 2 | 3 };
const SECTORS = [1, 2, 3] as const;

function SectorHistoryTable({
  sector, driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs,
}: HistoryProps) {
  const [activeSector, setActiveSector] = useState(sector);
  const histories = useMemo(() => SECTORS.map((sector) => buildDriverLapHistory({
    driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs, sector,
  })), [driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs]);
  const rows = [...new Map(histories.flat().map((row) => [row.lap, row])).values()]
    .sort((a, b) => b.lap - a.lap);
  if (rows.length === 0) {
    return <p className="px-3 pb-3 font-sans text-small text-muted">No completed sector history yet.</p>;
  }
  const rowMaps = histories.map((history) => new Map(history.map((row) => [row.lap, row])));
  const chartRows = histories[activeSector - 1]!;
  const best = chartRows.find((row) => row.personalBest);
  const series = buildTimingHistorySeries(chartRows.map((row) => ({
    lap: row.lap, seconds: row.deleted || row.outLap ? null : row.seconds,
  })));
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-3 pb-2">
        <span className="font-sans text-small text-muted">Sector trend</span>
        <Segmented
          options={SECTORS.map((value) => ({ value, label: `S${value}` }))}
          value={activeSector}
          onChange={setActiveSector}
        />
      </div>
      <TimingHistoryChart
        label={`S${activeSector}`}
        series={series}
        firstLap={Math.min(...rows.map((row) => row.lap))}
        lastLap={Math.max(...rows.map((row) => row.lap))}
        bestLap={best?.lap}
        fastestLaps={new Set(chartRows.filter((row) => row.sessionFastest).map((row) => row.lap))}
      />
      <div className="px-3 pb-2 font-sans text-small font-normal text-muted">
        <p>All session sectors, added as each split is reached. Purple marks session-fastest sectors at the time; green marks personal bests. Deltas are to each sector's PB. Deleted and out-lap times do not count for bests.</p>
        {best && (
          <p className={`mt-1 font-mono ${best.sessionFastest ? "text-purple-fg" : "text-green-fg"}`}>
            S{activeSector} PB {formatTimeSeconds(best.seconds)} · Lap {best.lap}
          </p>
        )}
      </div>
      <table className="w-full font-mono text-small font-normal tabular-nums text-fg">
        <thead className="sticky top-0 bg-surface text-tiny uppercase text-muted">
          <tr>
            <th scope="col" className="px-1.5 py-2 text-left">Lap</th>
            {SECTORS.map((sector) => (
              <th key={sector} scope="col" className="px-1.5 py-2 text-right">S{sector}</th>
            ))}
            <th scope="col" className="px-1.5 py-2 text-left">Tyres</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const tyreLabel = row.tyre
              ? `${row.tyre.compound}, ${row.tyre.age} lap${row.tyre.age === 1 ? "" : "s"} old at lap start`
              : undefined;
            return (
              <tr key={row.lap} className="border-t border-panel">
                <th scope="row" className="whitespace-nowrap px-1.5 py-2 text-left font-normal">
                  Lap {row.lap}
                  {row.deleted ? <span className="block font-sans text-tiny text-red-fg">Deleted</span>
                    : row.outLap && <span className="block font-sans text-tiny text-muted">Out lap</span>}
                </th>
                {rowMaps.map((byLap, index) => {
                  const split = byLap.get(row.lap);
                  return (
                    <td key={SECTORS[index]} className={`whitespace-nowrap px-1.5 py-2 text-right ${split?.sessionFastest ? "bg-purple-tint text-purple-fg" : split?.personalBest ? "bg-green-tint text-green-fg" : ""}`}>
                      <span className={split?.deleted ? "text-muted line-through" : ""}>
                        {formatTimeSeconds(split?.seconds ?? null) ?? "—"}
                      </span>
                      {split?.delta !== undefined && split.delta !== null && (
                        <span className="block text-tiny">
                          {split.personalBest ? "PB" : `+${split.delta.toFixed(3)}`}
                        </span>
                      )}
                      {split?.sessionFastest && <span className="block font-sans text-tiny font-bold">Fastest</span>}
                    </td>
                  );
                })}
                <td className="px-1.5 py-2">
                  {row.tyre ? (
                    <span className="inline-flex items-center gap-1" aria-label={tyreLabel} title={tyreLabel}>
                      <CompoundRing compound={row.tyre.compound} size="sm" />
                      <span>{row.tyre.age}L</span>
                    </span>
                  ) : <span className="text-muted">—</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

export function DriverSectorHistory({
  driver, children, ...props
}: HistoryProps & { driver?: Driver; children: ReactNode }) {
  const enabled = useSettings((state) => state.timingSectorHistoryEnabled);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  return (
    <TimingHistoryPopover
      enabled={enabled}
      title="Sector history"
      identity={identity}
      triggerLabel={`S${props.sector} for ${identity}: show sector history`}
      dialogLabel={`Sector history for ${identity}`}
      closeLabel="Close sector history"
      content={<SectorHistoryTable {...props} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
