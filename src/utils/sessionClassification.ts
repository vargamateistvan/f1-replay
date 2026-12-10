import type { Driver, SessionResult } from "@/api/types";
import { canonicalTeamName } from "@/utils/identity";
import { parseIntervalSeconds } from "@/utils/intervals";
import { resultPoints } from "@/utils/standings";
import { isSprintSession } from "@/utils/session";

/** Race finishing time as `h:mm:ss:mmm` without a leading zero on hours. */
export function formatFinishingTime(
  seconds: number | number[] | null,
): string | null {
  if (seconds === null) return null;

  const value = Array.isArray(seconds) ? (seconds[0] ?? null) : seconds;
  if (value === null || !Number.isFinite(value)) return null;

  const totalMs = Math.max(0, Math.round(value * 1000));
  const hours = Math.floor(totalMs / 3_600_000);
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const millis = totalMs % 1000;

  return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(millis).padStart(3, "0")}`;
}

export function formatFinishingTimeDelta(
  seconds: number | number[] | null,
): string | null {
  const formatted = formatFinishingTime(seconds);
  return formatted ? `+${formatted}` : null;
}

function normalizeGapToken(
  value: number | string | number[] | null,
): string | null {
  if (value === null) return null;
  if (Array.isArray(value)) return value.length ? String(value[0]) : null;
  if (typeof value === "number")
    return Number.isInteger(value) ? String(value) : value.toFixed(3);
  return value;
}

export function formatClassificationGap(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("+") || trimmed.startsWith("-")) return trimmed;

  const numericLike = /^\d+(?:[.:]\d+)*$/.test(trimmed);
  return numericLike ? `+${trimmed}` : trimmed;
}

function raceGapSeconds(result: SessionResult): number | null {
  return parseIntervalSeconds(
    normalizeGapToken(result.gap_to_leader as number | string | number[] | null),
  );
}

function raceDurationSeconds(result: SessionResult): number | null {
  const raw = result.duration;
  const value = Array.isArray(raw) ? (raw[0] ?? null) : raw;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function previousClassifiedIndex(
  sorted: readonly SessionResult[],
  index: number,
): number {
  for (let i = index - 1; i >= 0; i--) {
    const row = sorted[i];
    if (row.position !== null && !row.dsq && !row.dns) return i;
  }
  return -1;
}

/** Gap behind the leader for race/sprint rows (null for the winner). */
export function raceGapToLeaderDisplay(result: SessionResult): string | null {
  if (result.position === 1) return null;
  return (
    formatClassificationGap(
      normalizeGapToken(result.gap_to_leader as number | string | number[] | null),
    ) ??
    formatFinishingTimeDelta(result.duration) ??
    null
  );
}

/** Interval to the classified car directly ahead in the same session result. */
export function raceIntervalToAhead(
  sorted: readonly SessionResult[],
  index: number,
): string | null {
  const current = sorted[index];
  if (!current || current.position === 1) return null;

  const prevIndex = previousClassifiedIndex(sorted, index);
  if (prevIndex < 0) return null;
  const previous = sorted[prevIndex];

  const curGap = raceGapSeconds(current);
  const prevGap = raceGapSeconds(previous);
  if (curGap !== null && prevGap !== null) {
    const delta = curGap - prevGap;
    return delta <= 0 && delta !== 0 ? null : `+${delta.toFixed(3)}`;
  }

  const curDur = raceDurationSeconds(current);
  const prevDur = raceDurationSeconds(previous);
  if (curDur !== null && prevDur !== null) {
    const delta = curDur - prevDur;
    return delta < 0 ? null : `+${delta.toFixed(3)}`;
  }

  return null;
}

export interface ConstructorSessionStanding {
  position: number;
  name: string;
  color: string;
  points: number;
}

export function constructorSessionStandings(
  results: readonly SessionResult[],
  drivers: readonly Driver[],
  sessionName: string,
): ConstructorSessionStanding[] {
  const teamByDriver = new Map(
    drivers.map((driver) => [driver.driver_number, driver.team_name]),
  );
  const colorByDriver = new Map(
    drivers.map((driver) => [driver.driver_number, driver.team_colour]),
  );
  const knownTeams = [
    ...new Set(drivers.map((driver) => driver.team_name).filter(Boolean)),
  ] as string[];
  const isSprint = isSprintSession(sessionName);

  const pointsByTeam = new Map<string, number>();
  const colorByTeam = new Map<string, string>();

  for (const result of results) {
    if (result.dns) continue;
    const earned = resultPoints(result, isSprint);
    if (earned <= 0) continue;
    const rawTeam = teamByDriver.get(result.driver_number);
    if (!rawTeam) continue;
    const team = canonicalTeamName(rawTeam, knownTeams);
    pointsByTeam.set(team, (pointsByTeam.get(team) ?? 0) + earned);
    const color = colorByDriver.get(result.driver_number);
    if (color && !colorByTeam.has(team)) colorByTeam.set(team, color);
  }

  return [...pointsByTeam.entries()]
    .map(([name, points]) => ({
      position: 0,
      name,
      color: colorByTeam.get(name) ?? "888888",
      points,
    }))
    .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
    .map((row, index) => ({ ...row, position: index + 1 }));
}
