import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Weather } from "@/api/types";
import { useSettings } from "@/stores/settings";
import { TrackClockPanel, WeatherPanel } from "./InfoPanels";
import { PitRejoinPanel } from "./PitRejoinPanel";
import { QuickTrackSettings } from "./QuickTrackSettings";
import { formatTrackClock } from "../trackMapFormat";


const weather: Weather = {
  session_key: 1,
  meeting_key: 1,
  date: "2026-07-26T12:30:08Z",
  track_temperature: 45.8,
  air_temperature: 23.9,
  humidity: 40,
  pressure: 784,
  wind_speed: 2.8,
  wind_direction: 290,
  rainfall: 0,
};

function ClosablePanels() {
  const showClock = useSettings((s) => s.mapShowClock);
  const showWeather = useSettings((s) => s.mapShowWeather);
  const showPit = useSettings((s) => s.mapShowPitNowWidget);
  return (
    <>
      {showClock && <TrackClockPanel nowMs={Date.parse(weather.date)} sessionGmtOffset="+02:00" raining={false} />}
      {showWeather && <WeatherPanel weather={weather} metricSystem="metric" />}
      {showPit && (
        <PitRejoinPanel
          projection={{ position: 1, ahead: null, behind: null }}
          lossS={22}
          condition="normal"
          color="#E8002D"
          driverByNumber={new Map()}
        />
      )}
      <QuickTrackSettings view="2d" buttonClass="test-button" />
    </>
  );
}

describe("map information cards", () => {
  it("shows track and local clocks with their timezones in a compact frame", () => {
    const nowMs = Date.parse(weather.date);
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    render(<TrackClockPanel nowMs={nowMs} sessionGmtOffset="+02:00" raining={false} />);
    expect(screen.getByText("Track").parentElement).toHaveTextContent("14:30:08");
    expect(screen.getByText("Local").parentElement).toHaveTextContent(formatTrackClock(nowMs, "local", zone));
    expect(screen.getByTitle(`Local timezone: ${zone}`)).toHaveTextContent(zone);
    expect(screen.getByLabelText("Track time")).toHaveClass("w-56", "rounded-sm", "md:block", "bg-surface/70");
    expect(screen.getByText("Track Time")).toHaveClass("text-caption", "text-fg/80");
    expect(screen.getByText("Track")).toHaveClass("text-tiny");
  });

  it("retains temperatures, humidity, pressure and wind in dry conditions", () => {
    render(<WeatherPanel weather={weather} metricSystem="metric" />);
    expect(screen.getByText("Dry")).toBeInTheDocument();
    expect(screen.getByText("45.8")).toHaveTextContent("°C");
    expect(screen.getByText("23.9")).toHaveTextContent("°C");
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText("784 hPa")).toBeInTheDocument();
    expect(screen.getByText("m/s").parentElement).toHaveTextContent("2.8 m/s WNW");
    expect(screen.getByLabelText("Track weather")).toHaveClass("w-56", "rounded-sm", "bg-surface/70");
    expect(screen.getByText("Track Weather")).toHaveClass("text-caption", "text-fg/80");
    expect(screen.getByText("40%")).toHaveClass("text-caption");
  });

  it("shows a session sparkline and expandable charts when history exists", async () => {
    const sessionStartMs = Date.parse(weather.date);
    const later = {
      ...weather,
      date: new Date(sessionStartMs + 60_000).toISOString(),
      track_temperature: 44,
    };
    render(
      <WeatherPanel
        weather={weather}
        metricSystem="metric"
        weatherEntries={[weather, later]}
        sessionStartMs={sessionStartMs}
        sessionTimeMs={30_000}
      />,
    );
    expect(screen.queryByText("Temperature")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show weather history charts" }));
    await waitFor(() => {
      expect(screen.getByText("Temperature")).toBeInTheDocument();
      expect(screen.getByLabelText(/Temperature trend/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Wind speed trend/)).toBeInTheDocument();
      expect(screen.getByLabelText("Wet and dry periods")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Track weather")).toHaveClass("max-w-full");
  });

  it("preserves imperial conversion and highlights rain", () => {
    render(<WeatherPanel weather={{ ...weather, rainfall: 1 }} metricSystem="imperial" />);
    expect(screen.getByText("114.4")).toHaveTextContent("°F");
    expect(screen.getByText("75.0")).toHaveTextContent("°F");
    expect(screen.getByText("mph").parentElement).toHaveTextContent("6.3 mph");
    expect(screen.getByText("Rain")).toHaveClass("text-blue-fg", "bg-blue-tint");
    expect(screen.getByLabelText("Track weather")).toHaveClass("border-l-blue");
  });

  it.each([
    ["track time", "Track clock", "mapShowClock"],
    ["track weather", "Weather readings", "mapShowWeather"],
    ["pit now", "Pit now widget", "mapShowPitNowWidget"],
  ] as const)("closes %s and restores it from quick settings", (label, switchLabel, setting) => {
    useSettings.getState().reset();
    useSettings.setState({
      mapShowClock: true,
      mapShowWeather: true,
      mapShowPitNowWidget: true,
      mapShowPitRejoin: true,
      mapWeatherEffectsEnabled: true,
    });
    const { unmount } = render(<ClosablePanels />);
    const close = screen.getByRole("button", { name: `Close ${label}` });
    expect(close).toHaveClass("pointer-events-auto");
    fireEvent.click(close);
    expect(useSettings.getState()[setting]).toBe(false);
    expect(screen.queryByRole("button", { name: `Close ${label}` })).not.toBeInTheDocument();
    expect(useSettings.getState().mapShowPitRejoin).toBe(true);
    expect(useSettings.getState().mapWeatherEffectsEnabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Quick track settings" }));
    fireEvent.click(screen.getByRole("switch", { name: switchLabel }));
    expect(useSettings.getState()[setting]).toBe(true);
    expect(screen.getByRole("button", { name: `Close ${label}` })).toBeInTheDocument();
    unmount();
    useSettings.getState().reset();
  });
});
