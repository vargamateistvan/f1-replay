import { describe, expect, it } from "vitest";
import type { Weather } from "@/api/types";
import { buildWeatherHistoryRows, nearestWeatherRow } from "@/utils/weatherHistory";

const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
const base: Weather = {
  air_temperature: 20,
  date: "2024-01-01T00:00:00Z",
  humidity: 50,
  meeting_key: 1,
  pressure: 1012,
  rainfall: 0,
  session_key: 1,
  track_temperature: 30,
  wind_direction: 90,
  wind_speed: 2,
};

describe("buildWeatherHistoryRows", () => {
  it("sorts samples by session time and converts units", () => {
    const later = {
      ...base,
      date: "2024-01-01T00:01:00Z",
      air_temperature: 19,
      track_temperature: 28,
      rainfall: 1,
      wind_speed: 3,
    };
    const rows = buildWeatherHistoryRows([later, base], sessionStartMs, "metric");
    expect(rows).toEqual([
      {
        ms: 0,
        air: 20,
        track: 30,
        wind: 2,
        humidity: 50,
        rain: 0,
      },
      {
        ms: 60_000,
        air: 19,
        track: 28,
        wind: 3,
        humidity: 50,
        rain: 1,
      },
    ]);
  });

  it("finds the closest sample to a session time", () => {
    const rows = buildWeatherHistoryRows(
      [
        { ...base, date: "2024-01-01T00:00:00Z" },
        { ...base, date: "2024-01-01T00:01:00Z", track_temperature: 28 },
      ],
      sessionStartMs,
      "metric",
    );
    expect(nearestWeatherRow(rows, 10_000)?.track).toBe(30);
    expect(nearestWeatherRow(rows, 50_000)?.track).toBe(28);
  });

  it("drops invalid and pre-session timestamps", () => {
    const rows = buildWeatherHistoryRows(
      [
        base,
        { ...base, date: "invalid" },
        { ...base, date: "2023-12-31T23:59:00Z" },
      ],
      sessionStartMs,
      "imperial",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.air).toBeCloseTo(68, 0);
  });
});