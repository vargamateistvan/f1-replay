import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WeatherWidgetHistory } from "./WeatherWidgetHistory";
import type { WeatherChartRow } from "@/utils/weatherHistory";

const rows: WeatherChartRow[] = [
  { ms: 0, air: 20, track: 30, wind: 2, humidity: 50, rain: 0 },
  { ms: 60_000, air: 19, track: 28, wind: 3, humidity: 55, rain: 1 },
];

describe("WeatherWidgetHistory", () => {
  it("renders four sparkline tiles with playheads", () => {
    const { container } = render(
      <WeatherWidgetHistory
        rows={rows}
        sessionTimeMs={30_000}
        metricSystem="metric"
      />,
    );
    expect(screen.getByText("Temperature")).toBeInTheDocument();
    expect(screen.getByText("Rain")).toBeInTheDocument();
    expect(container.querySelectorAll("svg")).toHaveLength(4);
    expect(container.querySelectorAll("line")).toHaveLength(4);
  });

  it("shows a tooltip for the nearest sample on hover", () => {
    const { container } = render(
      <WeatherWidgetHistory
        rows={rows}
        sessionTimeMs={30_000}
        metricSystem="metric"
      />,
    );
    const chart = container.querySelectorAll("[data-testid='weather-sparkline']")[0];
    expect(chart).toBeTruthy();
    Object.defineProperty(chart, "getBoundingClientRect", {
      configurable: true,
      value: () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        width: 200,
        height: 36,
        right: 200,
        bottom: 36,
        toJSON: () => ({}),
      }),
    });
    fireEvent.pointerMove(chart!, { clientX: 10, clientY: 10 });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Track 30.0°C");
    fireEvent.pointerLeave(chart!);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("returns nothing without enough samples", () => {
    const { container } = render(
      <WeatherWidgetHistory rows={[rows[0]]} sessionTimeMs={0} metricSystem="metric" />,
    );
    expect(container.firstChild).toBeNull();
  });
});