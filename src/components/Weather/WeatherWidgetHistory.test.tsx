import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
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

  it("returns nothing without enough samples", () => {
    const { container } = render(
      <WeatherWidgetHistory rows={[rows[0]]} sessionTimeMs={0} metricSystem="metric" />,
    );
    expect(container.firstChild).toBeNull();
  });
});