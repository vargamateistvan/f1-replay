import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FocusedTelemetry } from "@/components/FocusedTelemetry/FocusedTelemetry";
import type { Driver } from "@/api/types";
import { useSettings } from "@/stores/settings";

const state = vi.hoisted(() => ({
  t: 20_000,
  windowData: [] as unknown[],
  compareWindowData: [] as unknown[],
  lapData: [] as unknown[],
  compareLapData: [] as unknown[],
}));

vi.mock("@/timeline/clock", () => ({
  useTimeline: Object.assign(() => ({ t: state.t }), {
    getState: () => ({ t: state.t }),
    subscribe: () => () => {},
  }),
}));

vi.mock("@/hooks/useLocationChunks", () => ({
  chunkIndexFor: () => 0,
}));

vi.mock("@/hooks/useCarDataWindow", () => ({
  useCarDataWindow: (_s: unknown, driverNumber: number | null) => ({
    data: driverNumber === 16 ? state.compareWindowData : state.windowData,
  }),
}));

vi.mock("@/hooks/useCarDataForLap", () => ({
  useCarDataForLap: (_s: unknown, driverNumber: number | null) => ({
    data: driverNumber === 16 ? state.compareLapData : state.lapData,
  }),
}));

vi.mock("@/components/TelemetryChart/TelemetryChart", () => ({
  TelemetryChart: ({ title, series, deltaReferenceColor }: {
    title: string;
    series: Array<{ color: string }>;
    deltaReferenceColor?: string;
  }) => <div data-colors={series.map((item) => item.color).join(",")} data-reference-color={deltaReferenceColor}>{title}</div>,
}));

const driverA: Driver = {
  driver_number: 1,
  name_acronym: "VER",
  full_name: "Max Verstappen",
  team_colour: "3671C6",
} as Driver;

const driverB: Driver = {
  driver_number: 16,
  name_acronym: "LEC",
  full_name: "Charles Leclerc",
  team_colour: "E8002D",
} as Driver;

describe("FocusedTelemetry", () => {
  afterEach(() => {
    useSettings.setState({ metricSystem: "metric" });
  });

  beforeEach(() => {
    state.windowData = [];
    state.compareWindowData = [];
    state.lapData = [];
    state.compareLapData = [];
  });

  it.each([
    { layout: "panel", units: "metric", speed: 300, displayed: "300", color: "text-fg" },
    { layout: "widget", units: "metric", speed: 301, displayed: "301", color: "text-red" },
    { layout: "ring", units: "imperial", speed: 300, displayed: "186", color: "text-fg" },
    { layout: "ring", units: "imperial", speed: 301, displayed: "187", color: "text-red" },
  ] as const)("highlights $speed km/h in $layout with $units units", ({ layout, units, speed, displayed, color }) => {
    useSettings.setState({ metricSystem: units });
    state.windowData = [{
      date: "2024-01-01T00:00:10.000Z",
      speed,
      n_gear: 7,
      rpm: 11000,
      throttle: 100,
      brake: 0,
      drs: null,
    }];

    render(
      <FocusedTelemetry
        layout={layout}
        sessionKey={1}
        driver={driverA}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByText(displayed)).toHaveClass(color);
  });

  it("shows no-sample message and clear focus action", () => {
    const onClear = vi.fn();
    render(
      <FocusedTelemetry
        sessionKey={1}
        driver={driverA}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        onClear={onClear}
      />,
    );

    expect(
      screen.getByText("No telemetry at this point — scrub into the session"),
    ).toBeInTheDocument();
    const clearFocus = screen.getByRole("button", { name: "Clear focus" });
    expect(clearFocus).toHaveClass("hidden", "sm:flex");
    fireEvent.click(clearFocus);
    expect(onClear).toHaveBeenCalled();
  });

  it.each(["panel", "widget"] as const)("renders the HUD readouts in the %s layout", (layout) => {
    state.windowData = [
      {
        date: "2024-01-01T00:00:05.000Z",
        speed: 250,
        n_gear: 6,
        rpm: 10000,
        throttle: 100,
        brake: 0,
        drs: 0,
      },
      {
        date: "2024-01-01T00:00:10.000Z",
        speed: 312,
        n_gear: 0,
        rpm: 11000,
        throttle: 64,
        brake: 0,
        drs: 12,
      },
    ];

    render(
      <FocusedTelemetry
        layout={layout}
        sessionKey={1}
        driver={driverA}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        driverLap={23}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByText("312")).toBeInTheDocument();
    expect(screen.getByText("Gear")).toBeInTheDocument();
    expect(screen.getByTitle("Neutral")).toHaveTextContent("N");
    expect(screen.getByRole("img", { name: "11000 rpm" })).toBeInTheDocument();
    expect(screen.getByTitle(/^DRS open/)).toBeInTheDocument();
    expect(screen.getByText(/#1 · L23/)).toBeInTheDocument();
    expect(screen.getByTestId("focused-speed-trace")).toBeInTheDocument();
    if (layout === "widget") {
      expect(screen.getByText("Driver telemetry")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Clear focus" })).not.toHaveClass("hidden");
      const drsState = screen.getByText("DRS");
      expect(drsState.parentElement).toContainElement(
        screen.getByTitle("Neutral"),
      );
    } else {
      expect(screen.getByText("DRS")).toBeInTheDocument();
    }
  });

  it.each(["panel", "widget", "ring"] as const)("hides the DRS badge without DRS data in %s", (layout) => {
    state.windowData = [
      {
        date: "2024-01-01T00:00:10.000Z",
        speed: 280,
        n_gear: 7,
        rpm: 11500,
        throttle: 100,
        brake: 0,
        drs: null,
      },
    ];

    render(
      <FocusedTelemetry
        layout={layout}
        sessionKey={1}
        driver={driverA}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByTitle("Gear 7")).toBeInTheDocument();
    expect(screen.queryByText("DRS")).not.toBeInTheDocument();
  });

  it("shows DRS eligibility in the shared telemetry badge", () => {
    state.windowData = [
      {
        date: "2024-01-01T00:00:10.000Z",
        speed: 280,
        n_gear: 7,
        rpm: 11500,
        throttle: 100,
        brake: 0,
        drs: 8,
      },
    ];

    render(
      <FocusedTelemetry
        sessionKey={1}
        driver={driverA}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByTitle("DRS eligible (raw value 8)")).toBeInTheDocument();
  });

  it.each([
    [0, "closed", "border-panel"],
    [8, "eligible", "bg-green-tint"],
    [12, "open", "bg-green"],
  ] as const)("uses the timing DRS badge for raw state %s", (drs, label, style) => {
    state.windowData = [{
      date: "2024-01-01T00:00:10.000Z",
      speed: 280,
      n_gear: 7,
      rpm: 11500,
      throttle: 100,
      brake: 0,
      drs,
    }];

    render(
      <FocusedTelemetry
        layout="widget"
        sessionKey={1}
        driver={driverA}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        onClear={vi.fn()}
      />,
    );

    expect(screen.getByTitle(`DRS ${label} (raw value ${drs})`))
      .toHaveTextContent("DRS");
    expect(screen.getByTitle(`DRS ${label} (raw value ${drs})`))
      .toHaveClass("px-1", "text-micro", style);
  });

  it.each([false, true])("shows the ring driver photo and acronym, expanded=%s", (expanded) => {
    state.windowData = [{
      date: "2024-01-01T00:00:05.000Z", speed: 250, n_gear: 6,
      rpm: 11000, throttle: 95, brake: 0, drs: 8,
    }, {
      date: "2024-01-01T00:00:10.000Z", speed: 280, n_gear: 7,
      rpm: 11500, throttle: 100, brake: 0, drs: 8,
    }];
    render(
      <FocusedTelemetry layout="ring" expandedRing={expanded} sessionKey={1}
        driver={{ ...driverA, headshot_url: "https://example.test/ver.png" }}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")} onClear={vi.fn()} />,
    );
    expect(screen.getByText("280")).toBeInTheDocument();
    expect(screen.getByTitle("DRS eligible (raw value 8)")).toHaveTextContent("DRS");
    expect(screen.getByTitle("Gear 7")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "11500 rpm" })).toBeInTheDocument();
    expect(screen.getByTestId("focused-speed-trace")).toBeInTheDocument();
    expect(screen.getByText("VER")).toBeInTheDocument();
    expect(screen.queryByText("Driver telemetry")).not.toBeInTheDocument();
    const photo = screen.getByRole("img", { name: "Max Verstappen" });
    expect(photo).toHaveAttribute("src", "https://example.test/ver.png");
    fireEvent.error(photo);
    expect(screen.queryByRole("img", { name: "Max Verstappen" })).not.toBeInTheDocument();
    expect(screen.getAllByText("VER").some((element) => element.getAttribute("aria-hidden") === "true")).toBe(true);
  });

  it.each(["panel", "widget"] as const)("renders compare controls and telemetry charts in %s layout", (layout) => {
    const onClearCompare = vi.fn();
    state.windowData = [
      {
        date: "2024-01-01T00:00:10.000Z",
        speed: 300,
        n_gear: 7,
        rpm: 12000,
        throttle: 95,
        brake: 5,
        drs: 12,
      },
    ];
    state.compareWindowData = [
      {
        date: "2024-01-01T00:00:10.000Z",
        speed: 290,
        n_gear: 6,
        rpm: 11500,
        throttle: 90,
        brake: 8,
        drs: 8,
      },
    ];
    state.lapData = [
      { distM: 0, speed: 200, throttle: 50 },
      { distM: 100, speed: 210, throttle: 60 },
    ];
    state.compareLapData = [
      { distM: 0, speed: 198, throttle: 48 },
      { distM: 100, speed: 208, throttle: 58 },
    ];

    render(
      <FocusedTelemetry
        layout={layout}
        sessionKey={1}
        driver={driverA}
        compareDriver={driverB}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        driverLap={10}
        compareDriverLap={10}
        onClear={vi.fn()}
        onClearCompare={onClearCompare}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Clear comparison driver" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Speed \(km\/h\) · L10 vs L10/),
    ).toBeInTheDocument();
    expect(screen.getByText("LEC ahead (+)")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Clear comparison driver" }),
    );
    expect(onClearCompare).toHaveBeenCalled();
  });

  it("uses the same secondary team color for every comparison chart", () => {
    state.lapData = [
      { distM: 0, timeS: 0, speed: 200, throttle: 50 },
      { distM: 100, timeS: 2, speed: 210, throttle: 60 },
    ];
    state.compareLapData = [
      { distM: 0, timeS: 0, speed: 198, throttle: 48 },
      { distM: 100, timeS: 3, speed: 208, throttle: 58 },
    ];

    const { rerender } = render(
      <FocusedTelemetry
        sessionKey={1}
        driver={driverA}
        compareDriver={{ ...driverB, team_colour: driverA.team_colour }}
        sessionStartMs={0}
        driverLap={10}
        compareDriverLap={10}
        onClear={vi.fn()}
      />,
    );
    const speed = screen.getByText(/Speed \(km\/h\) · L10 vs L10/);
    const throttle = screen.getByText("Throttle");
    const delta = screen.getByText("LEC ahead (+)");
    expect(speed).toHaveAttribute("data-colors", "#3671C6,#a5bfe5");
    expect(throttle).toHaveAttribute("data-colors", "#3671C6,#a5bfe5");
    expect(delta).toHaveAttribute("data-colors", "#a5bfe5");
    expect(delta).toHaveAttribute("data-reference-color", "#3671C6");

    rerender(
      <FocusedTelemetry
        sessionKey={1}
        driver={driverA}
        compareDriver={driverB}
        sessionStartMs={0}
        driverLap={10}
        compareDriverLap={10}
        onClear={vi.fn()}
      />,
    );
    expect(screen.getByText("LEC ahead (+)")).toHaveAttribute("data-colors", "#E8002D");
  });
});
