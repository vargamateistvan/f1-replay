import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { TimingHistoryChart } from "./TimingHistoryChart";

describe("TimingHistoryChart", () => {
  it.each(["Gap", "Interval", "Lap time", "S1", "S2", "S3"] as const)("shows labelled lap and time axes for %s", (label) => {
    const lapTimes = label !== "Gap" && label !== "Interval";
    render(
      <TimingHistoryChart label={label} firstLap={1} lastLap={9}
        series={[[{ lap: 1, seconds: 90 }, { lap: 9, seconds: 88 }]]} />,
    );
    const chart = screen.getByRole("img", { name: `${label} trend by lap` });
    const lapAxis = within(chart).getByRole("group", { name: "Lap axis" });
    const timeAxis = within(chart).getByRole("group", { name: "Time axis" });
    expect(within(lapAxis).getAllByText(/^Lap \d+$/, { selector: "text" }).map((tick) => tick.textContent))
      .toEqual(["Lap 1", "Lap 3", "Lap 5", "Lap 7", "Lap 9"]);
    expect(within(lapAxis).getByText("Lap", { selector: "text" })).toBeInTheDocument();
    expect(within(timeAxis).getByText(lapTimes ? "Time" : `${label} (s)`)).toBeInTheDocument();
    for (const tick of lapTimes ? ["1:27:800", "1:29:000", "1:30:200"] : ["0.0", "45.0", "90.0"]) {
      expect(within(timeAxis).getByText(tick, { selector: "text" })).toBeInTheDocument();
    }
    const horizontal = lapAxis.querySelector("line")!;
    const vertical = timeAxis.querySelector("line")!;
    expect(horizontal.getAttribute("y1")).toBe(horizontal.getAttribute("y2"));
    expect(vertical.getAttribute("x1")).toBe(vertical.getAttribute("x2"));
    expect(Number(horizontal.getAttribute("x2"))).toBeGreaterThan(Number(horizontal.getAttribute("x1")));
    expect(Number(vertical.getAttribute("y2"))).toBeGreaterThan(Number(vertical.getAttribute("y1")));
  });

  it("uses integer lap ticks across a long session, including Start and the final lap", () => {
    render(
      <TimingHistoryChart label="Gap" firstLap={0} lastLap={71}
        series={[[{ lap: 1, seconds: 4 }, { lap: 71, seconds: 8 }]]} />,
    );
    const axis = screen.getByRole("group", { name: "Lap axis" });
    const labels = within(axis).getAllByText(/^(Start|Lap \d+)$/, { selector: "text" });
    expect(labels).toHaveLength(5);
    expect(labels[0]).toHaveTextContent("Start");
    expect(labels.at(-1)).toHaveTextContent("Lap 71");
  });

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
    const timeAxis = within(chart).getByRole("group", { name: "Time axis" }).querySelector("line")!;
    const lapAxis = within(chart).getByRole("group", { name: "Lap axis" });
    const horizontal = lapAxis.querySelector("line")!;
    expect(Number(point.getAttribute("cx"))).toBe(
      (Number(horizontal.getAttribute("x1")) + Number(horizontal.getAttribute("x2"))) / 2,
    );
    expect(Number(point.getAttribute("cy"))).toBeGreaterThan(Number(timeAxis.getAttribute("y1")));
    expect(Number(point.getAttribute("cy"))).toBeLessThan(Number(timeAxis.getAttribute("y2")));
    expect(within(lapAxis).getAllByText("Lap 4", { selector: "text" })).toHaveLength(1);
    expect(chart.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("shows an explicit empty state when all lap times are ineligible", () => {
    render(<TimingHistoryChart label="Lap time" firstLap={1} lastLap={3} series={[]} />);
    expect(screen.getByText("No valid lap times to chart.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows the nearest lap time while hovering and hides it on leave", () => {
    render(
      <TimingHistoryChart label="S1" firstLap={1} lastLap={2} bestLap={2}
        previousBestLaps={new Set([1])}
        series={[[{ lap: 1, seconds: 20 }, { lap: 2, seconds: 19 }]]} />,
    );
    const chart = screen.getByRole("img", { name: "S1 trend by lap" });
    chart.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 360, bottom: 160, width: 360, height: 160, toJSON: () => ({}),
    });
    fireEvent.pointerMove(chart, { clientX: 70, clientY: 40 });
    const first = screen.getByRole("tooltip");
    expect(first).toHaveTextContent("Lap 1");
    expect(first).toHaveTextContent("20:000 · Previous PB");
    fireEvent.pointerMove(chart, { clientX: 348, clientY: 40 });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Lap 2");
    expect(screen.getByRole("tooltip")).toHaveTextContent("19:000 · PB");
    fireEvent.pointerLeave(chart);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("marks an out lap without adding it to the pace line and shows its time", () => {
    render(
      <TimingHistoryChart label="Lap time" firstLap={1} lastLap={3}
        series={[[{ lap: 1, seconds: 90 }, { lap: 3, seconds: 88 }]]}
        outLaps={[{ lap: 2, seconds: 108 }]}
      />,
    );
    const chart = screen.getByRole("img", { name: "Lap time trend by lap" });
    expect(within(chart).getByText("OL", { selector: "text" })).toBeInTheDocument();
    expect(within(chart).getByText("Out lap · Lap 2 · 1:48:000", { selector: "title" })).toBeInTheDocument();
    expect(chart.querySelectorAll("circle")).toHaveLength(2);
    chart.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 360, bottom: 160, width: 360, height: 160, toJSON: () => ({}),
    });
    fireEvent.pointerMove(chart, { clientX: 209, clientY: 80 });
    expect(screen.getByRole("tooltip")).toHaveTextContent("Lap 2");
    expect(screen.getByRole("tooltip")).toHaveTextContent("1:48:000 · Out lap");
  });
});
