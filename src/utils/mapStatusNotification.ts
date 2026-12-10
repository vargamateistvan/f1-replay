import { SPEEDS } from "@/constants";

/** Session-time window for map notification badges; scales with playback speed. */
export function mapStatusNotificationMs(
  baseMs: number,
  playbackSpeed: number,
): number {
  const speed = (SPEEDS as readonly number[]).includes(playbackSpeed)
    ? playbackSpeed
    : 1;
  return baseMs * speed;
}