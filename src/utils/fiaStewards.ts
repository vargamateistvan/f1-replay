const FIA_STEWARDS_PREFIX = /^FIA\s+STEWARDS\s*:\s*/i;

export interface FiaStewardsEvent {
  ms: number;
  message: string;
}

export function isFiaStewardsRaceControlMessage(message: string): boolean {
  return FIA_STEWARDS_PREFIX.test(message.trim());
}

/** Message body for the map badge: original text with the FIA STEWARDS prefix removed. */
export function fiaStewardsDisplayMessage(message: string): string {
  return message.trim().replace(FIA_STEWARDS_PREFIX, "").trim();
}

export function buildFiaStewardsEvents(
  messages: readonly { date: string; message: string }[],
  sessionStartMs: number,
): FiaStewardsEvent[] {
  return messages
    .filter((entry) => isFiaStewardsRaceControlMessage(entry.message))
    .map((entry) => ({
      ms: new Date(entry.date).getTime() - sessionStartMs,
      message: fiaStewardsDisplayMessage(entry.message),
    }))
    .filter((entry) => entry.ms >= 0 && entry.message.length > 0)
    .sort((a, b) => a.ms - b.ms);
}

export function activeFiaStewardsMessageAt(
  events: readonly FiaStewardsEvent[],
  tMs: number,
  notificationMs: number,
): string | null {
  let active: string | null = null;
  for (const event of events) {
    if (event.ms > tMs) break;
    if (tMs >= event.ms && tMs < event.ms + notificationMs) {
      active = event.message;
    }
  }
  return active;
}