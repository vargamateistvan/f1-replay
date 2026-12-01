import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { GapHistoryChart } from "./GapHistoryChart";
import type { GapHistoryRow } from "./gapHistory";

describe("GapHistoryChart", () => {
  it.each(["gap", "interval"] as const)("colours each %s segment by its change without bridging missing data or reference changes", (mode) => {
    const row = (lap: number, value: GapHistoryRow["value"], reference = 1): GapHistoryRow =>
      ({ lap, value, reference, change: null });
    render(
      <GapHistoryChart
        mode={mode}
        rows={[
          row(8, 1.5, 4), row(7, 1, 4), row(6, 2), row(5, "1 LAP"),
          row(4, 5), row(3, 5), row(2, 3), row(1, 4),
        ]}
        laps={undefined}
        pits={[]}
        raceControl={[]}
        driverNumber={16}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        cutoffUtcMs={Date.parse("2024-01-01T01:00:00Z")}
      />,
    );
    const chart = screen.getByRole("img", { name: `${mode === "gap" ? "Gap" : "Interval"} trend by lap` });
    const closing = chart.querySelectorAll("line.text-green-fg");
    const growing = chart.querySelectorAll("line.text-red-fg");
    const unchanged = chart.querySelectorAll("line.text-muted");
    expect(closing).toHaveLength(1);
    expect(growing).toHaveLength(2);
    expect(unchanged).toHaveLength(1);
    expect(Number(closing[0]!.getAttribute("y2"))).toBeLessThan(Number(closing[0]!.getAttribute("y1")));
    for (const segment of growing) {
      expect(Number(segment.getAttribute("y2"))).toBeGreaterThan(Number(segment.getAttribute("y1")));
    }
    expect(unchanged[0]!.getAttribute("y2")).toBe(unchanged[0]!.getAttribute("y1"));
    for (const title of ["Lap 1: 4.000 seconds", "Lap 6: 2.000 seconds", "Lap 7: 1.000 seconds"]) {
      expect(within(chart).getByText(title, { selector: "title" }).parentElement).toHaveClass("text-muted");
    }
  });
});
