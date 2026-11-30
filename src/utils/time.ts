export function formatTimeSeconds(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null;

  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const minutes = Math.floor(totalMs / 60_000);
  const wholeSeconds = Math.floor((totalMs % 60_000) / 1000);
  const milliseconds = totalMs % 1000;
  const msText = String(milliseconds).padStart(3, "0");

  if (minutes === 0) return `${wholeSeconds}:${msText}`;
  return `${minutes}:${String(wholeSeconds).padStart(2, "0")}:${msText}`;
}
