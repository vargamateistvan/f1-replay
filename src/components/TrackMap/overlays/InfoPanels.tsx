import { memo, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  ChevronDown,
  Clock3,
  CloudRain,
  LineChart,
  Sun,
  Droplets,
  Gauge,
  Thermometer,
  Wind,
} from "lucide-react";
import type { Weather } from "@/api/types";
import {
  temperatureUnitLabel,
  toDisplayTemperature,
  toDisplayWindSpeed,
  windSpeedUnitLabel,
  type UnitSystem,
} from "@/utils/units";
import {
  formatClockAtOffset,
  formatTrackClock,
  formatTrackTimeZoneId,
  parseGmtOffsetToMinutes,
  windDir,
} from "../trackMapFormat";
import { WEATHER_WIDGET_HISTORY_MAX_HEIGHT_PX } from "@/constants";
import { buildWeatherHistoryRows } from "@/utils/weatherHistory";
import { WeatherWidgetHistory } from "@/components/Weather/WeatherWidgetHistory";
import { WidgetCloseButton } from "./WidgetCloseButton";

function panelClass(raining: boolean, wide = false): string {
  const tint = raining
    ? "border-l-blue"
    : "border-l-line";
  const width = wide ? "w-[min(calc(100vw-1.5rem),20rem)]" : "w-56";
  return `hidden md:block ${width} max-w-full overflow-hidden rounded-sm border border-panel border-l-2 bg-surface/70 text-fg shadow-sm backdrop-blur-sm ${tint}`;
}

const HEADER_CLASS = "flex items-center gap-1.5 border-b border-panel px-2 py-1 text-caption font-black uppercase tracking-caps text-fg/80";

function PanelRow({
  icon,
  label,
  children,
}: {
  icon?: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-1">
      <span
        className={`${icon ? "inline-flex items-center gap-1 " : ""}text-tiny uppercase tracking-wider text-muted`}
      >
        {icon}
        {label}
      </span>
      <span className="whitespace-nowrap text-caption font-mono tabular-nums text-fg text-right">
        {children}
      </span>
    </div>
  );
}

/** Track-local and viewer-local wall clock at the playhead. */
export function TrackClockPanel({
  nowMs,
  sessionGmtOffset,
  raining,
}: {
  /** UTC ms at the playhead. */
  nowMs: number;
  sessionGmtOffset: string | null;
  raining: boolean;
}) {
  const trackOffsetMinutes = useMemo(
    () => parseGmtOffsetToMinutes(sessionGmtOffset),
    [sessionGmtOffset],
  );
  const browserTimeZone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    [],
  );
  return (
    <div className={panelClass(raining)} aria-label="Track time">
      <div className={HEADER_CLASS}>
        <Clock3 size={10} strokeWidth={2.2} aria-hidden="true" />
        Track Time
        <span className="ml-auto">
          <WidgetCloseButton setting="mapShowClock" label="track time" />
        </span>
      </div>
      <div className="grid grid-cols-2 divide-x divide-panel">
        <div className="min-w-0 px-2 py-1">
          <div className="text-tiny font-bold uppercase tracking-caps text-muted">Track</div>
          <div className="font-mono text-compact font-semibold tabular-nums leading-snug">
            {formatClockAtOffset(nowMs, trackOffsetMinutes)}
          </div>
          <div className="truncate font-mono text-micro text-muted" title={`Track timezone: ${formatTrackTimeZoneId(trackOffsetMinutes)}`}>
            {formatTrackTimeZoneId(trackOffsetMinutes)}
          </div>
        </div>
        <div className="min-w-0 px-2 py-1">
          <div className="text-tiny font-bold uppercase tracking-caps text-muted">Local</div>
          <div className="font-mono text-compact font-semibold tabular-nums leading-snug">
            {formatTrackClock(nowMs, "local", browserTimeZone)}
          </div>
          <div className="truncate font-mono text-micro text-muted" title={`Local timezone: ${browserTimeZone}`}>
            {browserTimeZone}
          </div>
        </div>
      </div>
    </div>
  );
}

export const WeatherPanel = memo(function WeatherPanel({
  weather,
  metricSystem,
  weatherEntries = [],
  sessionStartMs = 0,
  sessionTimeMs = 0,
}: {
  weather: Weather;
  metricSystem: UnitSystem;
  weatherEntries?: readonly Weather[];
  sessionStartMs?: number;
  sessionTimeMs?: number;
}) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyRows = useMemo(
    () =>
      sessionStartMs > 0
        ? buildWeatherHistoryRows(weatherEntries, sessionStartMs, metricSystem)
        : [],
    [weatherEntries, sessionStartMs, metricSystem],
  );
  const historyAvailable = historyRows.length >= 2;
  const raining = weather.rainfall > 0;
  const tempUnit = temperatureUnitLabel(metricSystem);
  return (
    <div className={panelClass(raining, historyOpen && historyAvailable)} aria-label="Track weather">
      <div className={HEADER_CLASS}>
        {raining
          ? <CloudRain size={10} strokeWidth={2.2} aria-hidden="true" />
          : <Sun size={10} strokeWidth={2.2} aria-hidden="true" />}
        Track Weather
        <span className={`rounded-sm border px-1 text-tiny font-bold ${
          historyAvailable ? "" : "ml-auto "
        }${
          raining ? "border-blue-line bg-blue-tint text-blue-fg" : "border-panel bg-sunken text-muted"
        }`}>
          {raining ? "Rain" : "Dry"}
        </span>
        {historyAvailable && (
          <button
            type="button"
            className="pointer-events-auto ml-auto flex h-5 items-center gap-0.5 rounded-sm border border-panel px-1 text-muted transition-colors hover:border-line hover:text-fg"
            aria-expanded={historyOpen}
            aria-label={historyOpen ? "Hide weather history charts" : "Show weather history charts"}
            onClick={() => setHistoryOpen((open) => !open)}
          >
            <LineChart size={10} strokeWidth={2.2} aria-hidden="true" />
            <ChevronDown
              size={10}
              strokeWidth={2.4}
              aria-hidden="true"
              className={`transition-transform ${historyOpen ? "rotate-180" : ""}`}
            />
          </button>
        )}
        <WidgetCloseButton setting="mapShowWeather" label="track weather" />
      </div>
      <div className="grid grid-cols-2 divide-x divide-panel">
        {([
          ["Track", weather.track_temperature],
          ["Air", weather.air_temperature],
        ] as const).map(([label, temperature]) => (
          <div key={label} className="px-2 py-1">
            <div className="flex items-center gap-1 text-tiny font-bold uppercase tracking-caps text-muted">
              <Thermometer size={9} strokeWidth={2.1} aria-hidden="true" />
              {label}
            </div>
            <div className="font-mono text-compact font-semibold tabular-nums leading-snug">
              {toDisplayTemperature(temperature, metricSystem).toFixed(1)}
              <span className="ml-1 text-tiny font-normal text-muted">°{tempUnit}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 border-t border-panel bg-sunken/20 px-2 py-1">
        <PanelRow
          icon={<Droplets size={9} strokeWidth={2.1} aria-hidden="true" />}
          label="Hum"
        >
          {weather.humidity}%
        </PanelRow>
        <PanelRow
          icon={<Gauge size={9} strokeWidth={2.1} aria-hidden="true" />}
          label="Press"
        >
          {weather.pressure.toFixed(0)} hPa
        </PanelRow>
        <div className="col-span-2">
          <PanelRow
            icon={<Wind size={9} strokeWidth={2.1} aria-hidden="true" />}
            label="Wind"
          >
            {toDisplayWindSpeed(weather.wind_speed, metricSystem).toFixed(1)}{" "}
            <span className="text-muted">{windSpeedUnitLabel(metricSystem)}</span>
            {" "}<span className="ml-2">{windDir(weather.wind_direction)}</span>
          </PanelRow>
        </div>
      </div>
      {historyAvailable && historyOpen && (
        <div
          data-map-widget-scroll
          className="pointer-events-auto cursor-default space-y-2 overflow-y-auto overscroll-contain border-t border-panel bg-sunken/30 px-2 py-1.5 pr-1"
          style={{ maxHeight: WEATHER_WIDGET_HISTORY_MAX_HEIGHT_PX }}
        >
            <WeatherWidgetHistory
              rows={historyRows}
              sessionTimeMs={sessionTimeMs}
              metricSystem={metricSystem}
            />
          <p className="pb-0.5 text-micro text-muted">
            Red line follows the playhead. Blue shading marks wet readings.
          </p>
        </div>
      )}
    </div>
  );
});
