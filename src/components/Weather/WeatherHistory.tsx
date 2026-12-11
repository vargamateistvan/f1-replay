import { useMemo } from "react";
import type { Weather } from "@/api/types";
import { WEATHER_CHART_HEIGHT } from "@/constants";
import { useSettings } from "@/stores/settings";
import { buildWeatherHistoryRows } from "@/utils/weatherHistory";
import { WeatherPanel } from "./WeatherPanel";
import { WeatherSessionCharts } from "./WeatherSessionCharts";

type Props = Readonly<{
  entries: Weather[];
  sessionKey: number | null;
  sessionStartMs: number;
  sessionTimeMs: number;
}>;

export function WeatherHistory({
  entries,
  sessionKey,
  sessionStartMs,
  sessionTimeMs,
}: Props) {
  const metricSystem = useSettings((s) => s.metricSystem);
  const rows = useMemo(
    () => buildWeatherHistoryRows(entries, sessionStartMs, metricSystem),
    [entries, sessionStartMs, metricSystem],
  );

  return (
    <div className="min-h-0 overflow-y-auto">
      <WeatherPanel
        entries={entries}
        sessionKey={sessionKey}
        sessionStartMs={sessionStartMs}
        sessionTimeMs={sessionTimeMs}
      />
      <div className="p-3">
        <p className="mb-3 text-xs text-muted">
          Full-session weather history (HH:mm:ss). The red line marks the playhead.
          Rain indicates wet or dry conditions, not rainfall amount.
        </p>
        {rows.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted">
            No weather history available
          </div>
        ) : (
          <WeatherSessionCharts
            rows={rows}
            sessionTimeMs={sessionTimeMs}
            metricSystem={metricSystem}
            chartHeight={WEATHER_CHART_HEIGHT}
          />
        )}
      </div>
    </div>
  );
}