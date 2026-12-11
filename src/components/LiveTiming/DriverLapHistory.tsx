import { useMemo, type ReactNode } from "react";
import { lapStartSessionMsForDriver } from "./timingHistoryJump";
import { TIMING_HISTORY_JUMP_HEAD_CELL, TimingHistoryJumpCell } from "./TimingHistoryJumpCell";
import type { Driver } from "@/api/types";
import { useSettings } from "@/stores/settings";
import type { TimingHistoryCellPad } from "@/constants";
import { formatTimeSeconds } from "@/utils/time";
import { buildDriverLapHistory, buildTimingHistorySeries } from "./lapHistory";
import { CompoundRing } from "./TyreBadge";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { TimingHistoryChart } from "./TimingHistoryChart";
import { TimingHistoryLapGroup } from "./TimingHistoryLapGroup";
import {
  TRACKER_HISTORY_CELL,
  TRACKER_HISTORY_HEAD,
  TRACKER_HISTORY_HEAD_CELL,
  TRACKER_HISTORY_ROW,
} from "@/components/RaceChart/trackerTable";

type HistoryProps = Omit<Parameters<typeof buildDriverLapHistory>[0], "sector">;

function LapHistoryTable({
  driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs, sessionStartMs,
}: HistoryProps & { sessionStartMs: number }) {
  const rows = useMemo(() => buildDriverLapHistory({
    driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs,
  }), [driverNumber, laps, stints, deletedLaps, cutoffUtcMs, lapStartCutoffMs]);
  const lapStarts = useMemo(
    () => lapStartSessionMsForDriver(laps, driverNumber, sessionStartMs),
    [driverNumber, laps, sessionStartMs],
  );
  const series = useMemo(() => buildTimingHistorySeries(rows.map((row) => ({
    lap: row.lap, seconds: row.deleted || row.outLap ? null : row.seconds,
  }))), [rows]);
  if (rows.length === 0) {
    return <p className="px-3 pb-3 font-sans text-small text-muted">No completed lap history yet.</p>;
  }
  const best = rows.find((row) => row.personalBest);
  const fastestLaps = new Set(rows.filter((row) => row.sessionFastest).map((row) => row.lap));
  const previousBestLaps = new Set(rows.filter((row) => row.previousPersonalBest).map((row) => row.lap));
  return (
    <>
      <TimingHistoryChart
        label="Lap time"
        series={series}
        firstLap={Math.min(...rows.map((row) => row.lap))}
        lastLap={Math.max(...rows.map((row) => row.lap))}
        bestLap={best?.lap}
        fastestLaps={fastestLaps}
        previousBestLaps={previousBestLaps}
        outLaps={rows.filter((row) => row.outLap).map((row) => ({ lap: row.lap, seconds: row.seconds }))}
      />
      <div className="px-3 pb-2 font-sans text-small font-normal text-muted">
        <p>Completed session laps. Purple marks every lap that set the session fastest at the time. Green marks the current personal best and every earlier personal best. Out laps are marked OL and stay off the pace line. Tyre age is at lap start.</p>
        {best && (
          <p className={`mt-1 font-mono ${best.sessionFastest ? "text-purple-fg" : "text-green-fg"}`}>
            Session PB {formatTimeSeconds(best.seconds)} · Lap {best.lap}
          </p>
        )}
      </div>
      <table className="w-full font-mono text-small font-normal tabular-nums text-fg">
        <thead className={TRACKER_HISTORY_HEAD}>
          <tr>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>Time</th>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-right`}>Δ PB</th>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-left`}>Tyres</th>
            <th scope="col" className={`${TRACKER_HISTORY_HEAD_CELL} text-left`}>Status</th>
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
            <TimingHistoryLapGroup key={row.lap} lap={row.lap} columns={5}>
              <tr className={`${TRACKER_HISTORY_ROW} ${row.sessionFastest ? "bg-purple-tint" : row.personalBest || row.previousPersonalBest ? "bg-green-tint" : ""}`}>
                <td className={`${TRACKER_HISTORY_CELL} whitespace-nowrap text-right ${row.deleted ? "text-muted line-through" : row.sessionFastest ? "text-purple-fg" : row.personalBest || row.previousPersonalBest ? "text-green-fg" : ""}`}>
                  {formatTimeSeconds(row.seconds) ?? "—"}
                </td>
                <td className={`${TRACKER_HISTORY_CELL} text-right text-muted`}>
                  {row.delta === null ? "—" : row.delta === 0 ? "0.000" : `+${row.delta.toFixed(3)}`}
                </td>
                <td className={TRACKER_HISTORY_CELL}>
                  {row.tyre ? (
                    <span className="inline-flex items-center gap-1" aria-label={tyreLabel} title={tyreLabel}>
                      <CompoundRing compound={row.tyre.compound} size="sm" />
                      <span>{row.tyre.age}L</span>
                    </span>
                  ) : <span className="text-muted">—</span>}
                </td>
                <td className={`${TRACKER_HISTORY_CELL} font-sans text-tiny`}>
                  <LapStatus row={row} />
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

export function DriverLapHistory({
  driver, mode, sessionStartMs, cellPad, children, ...props
}: HistoryProps & {
  driver?: Driver;
  mode: "best" | "last";
  sessionStartMs: number;
  cellPad?: TimingHistoryCellPad;
  children: ReactNode;
}) {
  const enabled = useSettings((state) => state.timingLapHistoryEnabled);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  const label = mode === "best" ? "Best lap" : "Last lap";
  return (
    <TimingHistoryPopover
      alignEnd
      cellPad={cellPad}
      enabled={enabled}
      title="Lap history"
      identity={identity}
      driver={driver}
      triggerLabel={`${label} for ${identity}: show lap history`}
      dialogLabel={`Lap history for ${identity}`}
      closeLabel="Close lap history"
      chartToggle
      content={<LapHistoryTable {...props} sessionStartMs={sessionStartMs} />}
    >
      {children}
    </TimingHistoryPopover>
  );
}

function LapStatus({ row }: { row: { deleted: boolean; outLap: boolean; sessionFastest: boolean; personalBest: boolean; previousPersonalBest: boolean } }) {
  if (row.deleted) return <span className="text-red-fg">Deleted</span>;
  if (row.outLap) return <span className="text-muted">Out lap</span>;
  if (!row.sessionFastest && !row.personalBest && !row.previousPersonalBest) return "—";
  return (
    <span className="font-bold">
      {row.sessionFastest && <span className="text-purple-fg">Fastest</span>}
      {row.sessionFastest && (row.personalBest || row.previousPersonalBest) && <span className="text-purple-fg"> · </span>}
      {row.personalBest && <span className="text-green-fg">PB</span>}
      {row.previousPersonalBest && <span className="text-green-fg">Previous PB</span>}
    </span>
  );
}
