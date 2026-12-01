import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { TimingHistoryChart } from "./TimingHistoryChart";

describe("TimingHistoryChart lap times", () => {
  it("marks every historical session-fastest point purple without recolouring trend segments", () => {
    render(
      <TimingHistoryChart label="Lap time" firstLap={1} lastLap={3} bestLap={3}
        fastestLaps={new Set([1, 2])}
        series={[[{ lap: 1, seconds: 90 }, { lap: 2, seconds: 89 }, { lap: 3, seconds: 88 }]]} />,
    );
    const chart = screen.getByRole("img", { name: "Lap time trend by lap" });
    expect(chart.querySelectorAll("circle.text-purple-fg")).toHaveLength(2);
    expect(within(chart).getByText("Lap 2: 1:29:000 · Session fastest", { selector: "title" }).parentElement).toHaveClass("text-purple-fg");
    expect(within(chart).getByText("Lap 3: 1:28:000 · PB", { selector: "title" }).parentElement).toHaveClass("text-green-fg");
    expect(chart.querySelectorAll("line.text-green-fg")).toHaveLength(2);
    expect(screen.getByText("Session fastest", { selector: "span" })).toHaveClass("text-purple-fg");
  });

  it.each(["Lap time", "S1", "S2", "S3"] as const)("fits %s times, colours faster/slower segments and highlights the PB", (label) => {
    render(
      <TimingHistoryChart
        label={label}
        firstLap={1}
        lastLap={4}
        bestLap={2}
        series={[[
          { lap: 1, seconds: 90 }, { lap: 2, seconds: 89 },
          { lap: 3, seconds: 91 }, { lap: 4, seconds: 91 },
        ]]}
      />,
    );
    const chart = screen.getByRole("img", { name: `${label} trend by lap` });
    const faster = chart.querySelectorAll("line.text-green-fg");
    const slower = chart.querySelectorAll("line.text-red-fg");
    expect(faster).toHaveLength(1);
    expect(slower).toHaveLength(1);
    expect(chart.querySelectorAll("line.text-muted")).toHaveLength(1);
    expect(Number(faster[0]!.getAttribute("y1")) - Number(faster[0]!.getAttribute("y2"))).toBeGreaterThan(20);
    expect(Number(slower[0]!.getAttribute("y2"))).toBeGreaterThan(Number(slower[0]!.getAttribute("y1")));
    expect(within(chart).getByText("1:28:800", { selector: "text" })).toBeInTheDocument();
    expect(within(chart).getByText("1:31:200", { selector: "text" })).toBeInTheDocument();
    const best = within(chart).getByText("Lap 2: 1:29:000 · PB", { selector: "title" }).parentElement!;
    const first = within(chart).getByText("Lap 1: 1:30:000", { selector: "title" }).parentElement!;
    expect(best).toHaveClass("text-green-fg");
    expect(Number(best.getAttribute("r"))).toBeGreaterThan(Number(first.getAttribute("r")));
  });

  it("centres a single lap and gives a constant lap time a non-zero readable range", () => {
    render(
      <TimingHistoryChart label="Lap time" firstLap={4} lastLap={4} bestLap={4}
        series={[[{ lap: 4, seconds: 90 }]]} />,
    );
    const chart = screen.getByRole("img", { name: "Lap time trend by lap" });
    const point = chart.querySelector("circle")!;
    const axes = chart.querySelectorAll("line");
    expect(axes).toHaveLength(2);
    expect(Number(point.getAttribute("cx"))).toBe(
      (Number(axes[0]!.getAttribute("x1")) + Number(axes[0]!.getAttribute("x2"))) / 2,
    );
    expect(Number(point.getAttribute("cy"))).toBeGreaterThan(Number(axes[0]!.getAttribute("y1")));
    expect(Number(point.getAttribute("cy"))).toBeLessThan(Number(axes[1]!.getAttribute("y1")));
    expect(within(chart).getAllByText("Lap 4", { selector: "text" })).toHaveLength(1);
    expect(chart.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("shows an explicit empty state when all lap times are ineligible", () => {
    render(<TimingHistoryChart label="Lap time" firstLap={1} lastLap={3} series={[]} />);
    expect(screen.getByText("No valid lap times to chart.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
