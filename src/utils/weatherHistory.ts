import type { Weather } from "@/api/types";
import {
  toDisplayTemperature,
  toDisplayWindSpeed,
  type UnitSystem,
} from "@/utils/units";

export type WeatherChartRow = {
  ms: number;
  air: number;
  track: number;
  wind: number;
  humidity: number;
  rain: number;
};

export function buildWeatherHistoryRows(
  entries: readonly Weather[],
  sessionStartMs: number,
  metricSystem: UnitSystem,
): WeatherChartRow[] {
  return entries
    .map((entry) => ({
      ms: Date.parse(entry.date) - sessionStartMs,
      air: toDisplayTemperature(entry.air_temperature, metricSystem),
      track: toDisplayTemperature(entry.track_temperature, metricSystem),
      wind: toDisplayWindSpeed(entry.wind_speed, metricSystem),
      humidity: entry.humidity,
      rain: entry.rainfall > 0 ? 1 : 0,
    }))
    .filter((row) => Number.isFinite(row.ms) && row.ms >= 0)
    .sort((a, b) => a.ms - b.ms);
}