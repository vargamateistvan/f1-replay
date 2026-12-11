import { useMemo, useState, type ReactNode } from "react";
import { lapStartSessionMsForDriver } from "./timingHistoryJump";
import { TIMING_HISTORY_JUMP_HEAD_CELL, TimingHistoryJumpCell } from "./TimingHistoryJumpCell";
import type { Driver } from "@/api/types";
import { Segmented } from "@/components/UI";
import { useSettings } from "@/stores/settings";
import { formatTimeSeconds } from "@/utils/time";
import { buildDriverLapHistory, buildTimingHistorySeries } from "./lapHistory";
import { CompoundRing } from "./TyreBadge";
import { TimingHistoryChart } from "./TimingHistoryChart";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { TimingHistoryLapGroup } from "./TimingHistoryLapGroup";
import {
  TRACKER_HISTORY_CELL,
  TRACKER_HISTORY_HEAD,
  TRACKER_HISTORY_HEAD_CELL,
  TRACKER_HISTORY_ROW,
} from "@/components/RaceChart/trackerTable";

type HistoryProps = Omit<Parameters<typeof buildDriverLapHistory>[0], "sector"> & { sector: 1 | 2 | 3 };
const SECTORS = [1, 2, 3] as const;

function SectorHistoryTable({
  sector, driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs, sessionStartMs,
}: HistoryProps & { sessionStartMs: number }) {
  const [activeSector, setActiveSector] = useState(sector);
  const histories = useMemo(() => SECTORS.map((sector) => buildDriverLapHistory({
    driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs, sector,
  })), [driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs]);
  const lapStarts = useMemo(
    () => lapStartSessionMsForDriver(laps, driverNumber, sessionStartMs),
    [driverNumber, laps, sessionStartMs],
  );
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
        previousBestLaps={new Set(chartRows.filter((row) => row.previousPersonalBest).map((row) => row.lap))}
        outLaps={chartRows.filter((row) => row.outLap).map((row) => ({ lap: row.lap, seconds: row.seconds }))}
      />
      <div className="px-3 pb-2 font-sans text-small font-normal text-muted">
        <p>All session sectors, added as each split is reached. Purple marks sectors that set the session fastest at the time. Green marks the current personal best and every earlier personal best. Out laps are marked OL and stay off the pace line. Deltas are to the current PB. Deleted and out-lap times do not count for bests.</p>
        {best && (
          <p className={`mt-1 font-mono ${best.sessionFastest ? "text-purple-fg" : "text-green-fg"}`}>
            S{activeSector} PB {formatTimeSeconds(best.seconds)} · Lap {best.lap}
          </p>
        )}
      </div>
      <table className="w-full font-mono text-small font-normal tabular-nums text-fg">
        <thead className={TRACKER_HISTORY_HEAD}>
          <tr>
            {SECTORS.map((sector) => (
              <th key={sector} scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>S{sector}</th>
            ))}
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-left`}>Tyres</th>
            <th scope="col" className={TIMING_HISTORY_JUMP_HEAD_CELL}>
              <span className="sr-only">Jump</span>
            </th>
          </tr>
        </thead>
        {rows.map((row) => {
          const tyreLabel = row.tyre
            ? `${row.tyre.compound}, ${row.tyre.age} lap${row.tyre.age === 1 ? "" : "s"} old at lap start`
            : undefined;
          return (
            <TimingHistoryLapGroup
              key={row.lap}
              lap={row.lap}
              columns={5}
              detail={row.deleted ? <span className="text-red-fg">Deleted</span>
                : row.outLap ? <span className="text-muted">Out lap</span> : undefined}
            >
              <tr className={TRACKER_HISTORY_ROW}>
                {rowMaps.map((byLap, index) => {
                  const split = byLap.get(row.lap);
                  return (
                    <td key={SECTORS[index]} className={`${TRACKER_HISTORY_CELL} whitespace-nowrap text-right ${split?.sessionFastest ? "bg-purple-tint text-purple-fg" : split?.personalBest || split?.previousPersonalBest ? "bg-green-tint text-green-fg" : ""}`}>
                      <span className={split?.deleted ? "text-muted line-through" : ""}>
                        {formatTimeSeconds(split?.seconds ?? null) ?? "—"}
                      </span>
                      {split?.delta !== undefined && split.delta !== null && (
                        <span className="block text-tiny">
                          {split.personalBest ? "PB" : `+${split.delta.toFixed(3)}`}
                        </span>
                      )}
                      {split?.previousPersonalBest && <span className="block font-sans text-tiny font-bold text-green-fg">Previous PB</span>}
                      {split?.sessionFastest && <span className="block font-sans text-tiny font-bold">Fastest</span>}
                    </td>
                  );
                })}
                <td className={TRACKER_HISTORY_CELL}>
                  {row.tyre ? (
                    <span className="inline-flex items-center gap-1" aria-label={tyreLabel} title={tyreLabel}>
                      <CompoundRing compound={row.tyre.compound} size="sm" />
                      <span>{row.tyre.age}L</span>
                    </span>
                  ) : <span className="text-muted">—</span>}
                </td>
                <TimingHistoryJumpCell ms={lapStarts.get(row.lap)} label={`lap ${row.lap}`} />
              </tr>
            </TimingHistoryLapGroup>
          );
        })}
      </table>
    </>
  );
}

export function DriverSectorHistory({
  driver, sessionStartMs, children,   sectorCellPad = "sector", ...props
}: HistoryProps & {
  driver?: Driver;
  sessionStartMs: number;
  sectorCellPad?: "sector" | "sectorWide" | "sectorLoose" | "sectorWideLoose";
  children: ReactNode;
}) {
  const enabled = useSettings((state) => state.timingSectorHistoryEnabled);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  return (
    <TimingHistoryPopover
      enabled={enabled}
      cellPad={sectorCellPad}
      title="Sector history"
      identity={identity}
      driver={driver}
      triggerLabel={`S${props.sector} for ${identity}: show sector history`}
      dialogLabel={`Sector history for ${identity}`}
      closeLabel="Close sector history"
      chartToggle
      content={<SectorHistoryTable {...props} sessionStartMs={sessionStartMs} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}
