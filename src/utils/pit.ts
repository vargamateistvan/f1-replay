import type { Pit } from "@/api/types";

/**
 * Time the car was in the pit lane (seconds). OpenF1 renamed `pit_duration` to
 * `lane_duration`; older sessions only have the former, so fall back.
 */
export function laneDuration(p: Pit): number | null {
  return p.lane_duration ?? p.pit_duration ?? null;
}

/**
 * Format a pit duration in seconds to one decimal place.
 */
export function formatPitDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;
  return Math.max(0, seconds).toFixed(1);
}

/**
 * Best available "pit stop" time to show the user, in seconds.
 * Prefers the stationary `stop_duration` (the number commentators quote, e.g.
 * 2.4s), falling back to total pit-lane time for sessions before the 2024 US GP.
 */
export function pitStopTime(p: Pit): number | null {
  return p.stop_duration ?? laneDuration(p);
}
