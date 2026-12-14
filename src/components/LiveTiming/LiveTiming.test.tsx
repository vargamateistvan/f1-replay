import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hoverTimingHistory } from "./timingHistoryHoverTest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { LiveTiming } from "@/components/LiveTiming/LiveTiming";
import { SETTINGS_DEFAULTS, useSettings } from "@/stores/settings";
import { mountRadioAudioHost } from "@/test/radioTestUtils";
import type {
  CarData,
  Driver,
  Interval,
  Lap,
  Pit,
  Position,
  RaceControl,
  Stint,
} from "@/api/types";

const drivers: Driver[] = [
  {
    driver_number: 1,
    name_acronym: "VER",
    full_name: "Max Verstappen",
    team_colour: "3671C6",
  },
  {
    driver_number: 16,
    name_acronym: "LEC",
    full_name: "Charles Leclerc",
    team_colour: "E8002D",
  },
] as unknown as Driver[];

function historyLap(lapNumber: number, seconds: number, driverNumber = 1): Lap {
  return {
    driver_number: driverNumber, lap_number: lapNumber,
    date_start: new Date(Date.parse("2024-01-01T00:00:00Z") + seconds * 1000).toISOString(),
    lap_duration: null, is_pit_out_lap: false, meeting_key: 1, session_key: 1,
    duration_sector_1: null, duration_sector_2: null, duration_sector_3: null,
    segments_sector_1: null, segments_sector_2: null, segments_sector_3: null,
    i1_speed: null, i2_speed: null, st_speed: null,
  };
}

describe("LiveTiming", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    useSettings.setState({
      metricSystem: "metric",
      timingPitHistoryEnabled: true,
      timingDriverHistoryEnabled: true,
      timingGapHistoryEnabled: true,
      timingPositionHistoryEnabled: true,
      timingLapHistoryEnabled: true,
      timingSectorHistoryEnabled: true,
      timingHistoryChartsVisible: true,
      timingDriverHistoryDefaultFilters: [...SETTINGS_DEFAULTS.timingDriverHistoryDefaultFilters],
    });
  });

  it("covers loading and empty states", () => {
    const baseProps = {
      drivers: [] as Driver[],
      positions: [] as Position[],
      intervals: [] as Interval[],
      pits: [] as Pit[],
      laps: [] as Lap[],
      sessionTimeMs: 0,
      sessionStartMs: 0,
    };

    const { rerender } = render(<LiveTiming {...baseProps} isLoading />);
    expect(screen.getByText("Loading timing data")).toBeInTheDocument();

    rerender(<LiveTiming {...baseProps} isLoading={false} />);
    expect(screen.getByText("No session selected")).toBeInTheDocument();

    rerender(<LiveTiming {...baseProps} sessionStartMs={1} />);
    expect(screen.getByText("Waiting for timing")).toBeInTheDocument();
  });

  it("renders known drivers before position samples arrive", () => {
    render(
      <LiveTiming
        drivers={drivers}
        positions={[]}
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={0}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
      />,
    );

    expect(screen.getAllByText("VER").length).toBeGreaterThan(0);
    expect(screen.getAllByText("LEC").length).toBeGreaterThan(0);
  });

  it("pins the mobile header below the tracker controls and releases it at the table end", () => {
    let mobile = true;
    const media = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: mobile, media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
    const stickyTop = createRef<HTMLDivElement>();
    const props = {
      drivers, positions: [], intervals: [], pits: [], laps: [],
      sessionTimeMs: 0, sessionStartMs: Date.parse("2024-01-01T00:00:00Z"),
      mobileStickyTopRef: stickyTop,
    };
    const { container, rerender } = render(<><div ref={stickyTop} /><LiveTiming {...props} /></>);
    const table = container.querySelector("table")!;
    const header = container.querySelector<HTMLTableRowElement>("thead tr")!;
    let tableTop = 200;
    vi.spyOn(table, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, tableTop, 800, 500));
    vi.spyOn(stickyTop.current!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 390, 90));
    vi.spyOn(header, "offsetHeight", "get").mockReturnValue(30);

    fireEvent.scroll(window);
    expect(header.style.transform).toBe("");
    tableTop = -100;
    fireEvent.scroll(window);
    expect(header.style.transform).toBe("translateY(190px)");
    tableTop = -500;
    fireEvent.scroll(window);
    expect(header.style.transform).toBe("translateY(470px)");
    mobile = false;
    fireEvent.resize(window);
    expect(header.style.transform).toBe("");
    mobile = true;
    fireEvent.scroll(window);
    rerender(<><div ref={stickyTop} /><LiveTiming {...props} isLoading /></>);
    expect(header.style.transform).toBe("");
    media.mockRestore();
  });

  it("applies mobile and desktop column choices independently to headers and rows", () => {
    const props = {
      drivers, positions: [], intervals: [], pits: [], laps: [],
      sessionTimeMs: 0, sessionStartMs: Date.parse("2024-01-01T00:00:00Z"),
      dense: true,
      showMobileGapColumn: true,
      showMobileIntervalColumn: true,
      showMobileCurrentLapColumn: true,
      showMobileSectorsColumns: true,
      showMobileS1Column: true,
      showMobileBestLapColumn: false,
      showIntervalColumn: false,
      columnVisibility: { gap: false, interval: false, currentLap: false, s1: false, bestLap: true },
    };
    const { container, rerender } = render(<LiveTiming {...props} />);
    const assertColumn = (label: string, classes: string[]) => {
      const headers = Array.from(container.querySelectorAll("thead th"));
      const index = headers.findIndex((header) => header.textContent?.trim() === label);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(headers[index]).toHaveClass(...classes);
      const cells = container.querySelectorAll("tbody tr")[0]!.querySelectorAll(":scope > td");
      expect(cells[index]).toHaveClass(...classes);
    };
    for (const label of ["Gap", "Interval", "Lap", "S1"]) {
      assertColumn(label, ["md:hidden"]);
    }
    assertColumn("Best Lap", ["hidden", "md:table-cell"]);

    rerender(<LiveTiming {...props} showMobileIntervalColumn={false}
      showMobileCurrentLapColumn={false} showMobileGapColumn={false}
      showMobileS1Column={false} showMobileBestLapColumn />);
    expect(screen.queryByText("Interval")).not.toBeInTheDocument();
    expect(screen.queryByText("Lap")).not.toBeInTheDocument();
    expect(screen.queryByText("Gap")).not.toBeInTheDocument();
    expect(screen.queryByText("S1")).not.toBeInTheDocument();
    expect(screen.getByText("Best Lap")).not.toHaveClass("hidden");
    expect(screen.getByText("Best Lap")).not.toHaveClass("md:hidden");
  });

  it("shows mobile telemetry even when desktop telemetry columns are disabled", () => {
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]} pits={[]} laps={[]}
        sessionTimeMs={0} sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        dense showDenseMobileTelemetry
        columnVisibility={{ speed: false, rpm: false, gear: false, thrBrk: false, drs: false }}
        carData={new Map([[1, {
          driver_number: 1, date: "2024-01-01T00:00:00Z", session_key: 1,
          meeting_key: 1, speed: 300, rpm: 12000, n_gear: 8,
          throttle: 98, brake: 0, drs: 12,
        }]])}
      />,
    );
    const row = screen.getByRole("button", { name: "Driver VER: show events" }).closest("tr")!;
    expect(within(row).getByText("300")).toBeInTheDocument();
    expect(within(row).getByText("12000")).toBeInTheDocument();
    expect(within(row).getByText("8")).toBeInTheDocument();
    expect(within(row).getByText("T")).toBeInTheDocument();
    expect(within(row).getByText("B")).toBeInTheDocument();
    expect(within(row).getByText("DRS")).toBeInTheDocument();
  });

  it.each([1, 2, 3])("opens all three sector histories from S%s with a chart initially on that sector", (sector) => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const onSelectDriver = vi.fn();
    const props = {
      drivers, positions: [], intervals: [], pits: [], onSelectDriver,
      laps: [
        { ...historyLap(1, 0, 16), lap_duration: 60,
          duration_sector_1: 20, duration_sector_2: 20, duration_sector_3: 20 },
        { ...historyLap(2, 60, 16),
          duration_sector_1: 19, duration_sector_2: 19, duration_sector_3: 19 },
        { ...historyLap(3, 120, 16),
          duration_sector_1: 18, duration_sector_2: 18, duration_sector_3: 18 },
      ],
      stints: [{
        driver_number: 16, compound: "SOFT", lap_start: 1, lap_end: 3,
        tyre_age_at_start: 0, stint_number: 1, meeting_key: 1, session_key: 1,
      }] satisfies Stint[],
      sessionStartMs, sessionTimeMs: 19_999, sessionName: "Practice 1",
    };
    const { rerender } = render(<LiveTiming {...props} />);
    const trigger = screen.getByRole("button", { name: `S${sector} for LEC: show sector history` });
    expect(trigger).toHaveClass("justify-center");
    hoverTimingHistory(trigger);
    const dialog = screen.getByRole("dialog", { name: "Sector history for LEC" });
    expect(dialog).toHaveTextContent("No completed sector history yet.");
    rerender(<LiveTiming {...props} sessionTimeMs={20_000} />);
    expect(within(dialog).getByRole("button", { name: `S${sector}` })).toHaveAttribute("aria-pressed", "true");
    const table = within(dialog).getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent))
      .toEqual(["S1", "S2", "S3", "Tyres", "Jump"]);
    const first = within(within(table).getByRole("rowgroup", { name: "Lap 1" })).getAllByRole("row")[1]!;
    expect(within(first).getAllByRole("cell").slice(0, 3).map((cell) => cell.textContent))
      .toEqual(["20:000PBFastest", "—", "—"]);
    expect(within(table).queryByRole("rowheader", { name: "Lap 2" })).not.toBeInTheDocument();
    rerender(<LiveTiming {...props} sessionTimeMs={79_000} />);
    const currentGroup = within(table).getByRole("rowgroup", { name: "Lap 2" });
    const current = within(currentGroup).getAllByRole("row")[1]!;
    expect(within(currentGroup).getByRole("rowheader", { name: "Lap 2" })).toBeInTheDocument();
    expect(within(current).getAllByRole("cell").slice(0, 3).map((cell) => cell.textContent))
      .toEqual(["19:000PBFastest", "—", "—"]);
    rerender(<LiveTiming {...props} sessionTimeMs={117_000} />);
    expect(within(table).getAllByRole("rowgroup")).toHaveLength(3);
    expect(within(table).queryByRole("rowheader", { name: "Lap 3" })).not.toBeInTheDocument();
    expect(current.querySelectorAll("td.bg-purple-tint")).toHaveLength(3);
    expect(within(current).getByLabelText("SOFT, 1 lap old at lap start")).toBeInTheDocument();
    for (const selected of [1, 2, 3]) {
      fireEvent.click(within(dialog).getByRole("button", { name: `S${selected}` }));
      const chart = within(dialog).getByRole("img", { name: `S${selected} trend by lap` });
      expect(chart.querySelectorAll("circle")).toHaveLength(2);
      expect(chart.querySelectorAll("circle.text-purple-fg")).toHaveLength(2);
      expect(dialog).toHaveTextContent(`S${selected} PB 19:000 · Lap 2`);
    }
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.focus(trigger);
    expect(within(screen.getByRole("dialog", { name: "Sector history for LEC" }))
      .getByRole("button", { name: `S${sector}` })).toHaveAttribute("aria-pressed", "true");
    fireEvent.pointerDown(document.body);
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Sector history for LEC" })).toBeInTheDocument();
    expect(onSelectDriver).not.toHaveBeenCalled();
    act(() => useSettings.getState().setSetting("timingSectorHistoryEnabled", false));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /S[123] for LEC: show sector history/ })).not.toBeInTheDocument();
  });

  it.each(["Best lap", "Last lap"])("opens %s history with elapsed deletions, PB and tyre age", (label) => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const date = (seconds: number) => new Date(sessionStartMs + seconds * 1000).toISOString();
    const onSelectDriver = vi.fn();
    const stints: Stint[] = [{
      driver_number: 16, compound: "SOFT", lap_start: 1, lap_end: 2,
      tyre_age_at_start: 2, stint_number: 1, meeting_key: 1, session_key: 1,
    }, {
      driver_number: 16, compound: "MEDIUM", lap_start: 3, lap_end: 4,
      tyre_age_at_start: 0, stint_number: 2, meeting_key: 1, session_key: 1,
    }];
    const control = (seconds: number, message: string): RaceControl => ({
      date: date(seconds), message, category: "Other", flag: null, driver_number: 16,
      scope: null, sector: null, lap_number: null, qualifying_phase: null,
      meeting_key: 1, session_key: 1,
    });
    const props = {
      drivers, positions: [], intervals: [], pits: [], stints, onSelectDriver,
      laps: [
        { ...historyLap(1, 0, 1), lap_duration: 59 },
        { ...historyLap(1, 0, 16), lap_duration: 60 },
        { ...historyLap(2, 60, 16), lap_duration: 58 },
        { ...historyLap(3, 118, 16), lap_duration: 59 },
        { ...historyLap(4, 177, 16), lap_duration: 57 },
      ],
      raceControl: [
        control(150, "CAR 16 (LEC) TIME 0:58.000 DELETED - TRACK LIMITS"),
        control(178, "CAR 16 (LEC) TIME 0:59.000 DELETED - TRACK LIMITS"),
        control(200, "CAR 16 (LEC) TIME 0:58.000 REINSTATED"),
      ],
      sessionStartMs, sessionTimeMs: 180_000,
    };
    const { rerender } = render(<LiveTiming {...props} />);
    const trigger = screen.getByRole("button", { name: `${label} for LEC: show lap history` });
    expect(trigger).toHaveClass("justify-end");
    hoverTimingHistory(trigger);
    const dialog = screen.getByRole("dialog", { name: "Lap history for LEC" });
    expect(dialog).toHaveTextContent("Session PB 1:00:000 · Lap 1");
    const chart = within(dialog).getByRole("img", { name: "Lap time trend by lap" });
    expect(chart.querySelectorAll("circle")).toHaveLength(1);
    expect(within(chart).getByText("Lap 1: 1:00:000 · PB", { selector: "title" })).toBeInTheDocument();
    expect(within(chart).queryByText(/Lap [234]:/, { selector: "title" })).not.toBeInTheDocument();
    expect(chart.compareDocumentPosition(within(dialog).getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const groups = within(dialog).getAllByRole("rowgroup").slice(1);
    expect(groups).toHaveLength(3);
    expect(groups[0]).toHaveTextContent("Lap 359:000");
    expect(groups[1]).toHaveTextContent("Deleted");
    expect(within(groups[1]).getByText("58:000")).toHaveClass("line-through");
    expect(within(groups[1]).getByLabelText("SOFT, 3 laps old at lap start")).toBeInTheDocument();
    expect(within(groups[0]).getByLabelText("MEDIUM, 0 laps old at lap start")).toBeInTheDocument();
    expect(within(groups[2]).getAllByRole("row")[1]).toHaveClass("bg-green-tint");
    expect(within(dialog).queryByText("Lap 4")).not.toBeInTheDocument();
    rerender(<LiveTiming {...props} sessionTimeMs={210_000} />);
    expect(dialog).toHaveTextContent("Session PB 58:000 · Lap 2");
    expect(chart.querySelectorAll("circle")).toHaveLength(2);
    expect(within(chart).getByText("Lap 2: 58:000 · PB · Session fastest", { selector: "title" }).parentElement).toHaveClass("text-purple-fg");
    expect(within(chart).queryByText(/Lap [34]:/, { selector: "title" })).not.toBeInTheDocument();
    const reinstated = within(within(dialog).getByRole("rowgroup", { name: "Lap 2" })).getAllByRole("row")[1]!;
    expect(reinstated).toHaveClass("bg-purple-tint");
    expect(within(reinstated).getByText("Fastest")).toHaveClass("text-purple-fg");
    expect(within(reinstated).getByText("PB")).toHaveClass("text-green-fg");
    expect(within(reinstated).getByText("58:000")).not.toHaveClass("line-through");
    expect(within(dialog).queryByText("Lap 4")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Charles Leclerc")).toBeInTheDocument();
    expect(within(dialog).getByText("#16")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.focus(trigger);
    expect(screen.getByRole("dialog", { name: "Lap history for LEC" })).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Lap history for LEC" })).toBeInTheDocument();
    expect(onSelectDriver).not.toHaveBeenCalled();
    act(() => useSettings.getState().setSetting("timingLapHistoryEnabled", false));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `${label} for LEC: show lap history` })).not.toBeInTheDocument();
    act(() => useSettings.getState().setSetting("timingLapHistoryEnabled", true));
    rerender(<LiveTiming {...props} sessionTimeMs={30_000} />);
    fireEvent.click(screen.getByRole("button", { name: `${label} for LEC: show lap history` }));
    expect(screen.getByText("No completed lap history yet.")).toBeInTheDocument();
    rerender(<LiveTiming {...props} sessionTimeMs={300_000} sessionName="Practice 1" chequeredMs={120_000} />);
    expect(within(screen.getByRole("dialog", { name: "Lap history for LEC" })).queryByText("Lap 4")).not.toBeInTheDocument();
    expect(within(screen.getByRole("dialog", { name: "Lap history for LEC" })).getByRole("rowheader", { name: "Lap 3" })).toBeInTheDocument();
  });

  it("opens elapsed gap/interval lap history on hover, focus and tap and respects the setting", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const intervals: Interval[] = [50, 110, 170].map((seconds, index) => ({
      date: new Date(sessionStartMs + seconds * 1000).toISOString(),
      driver_number: 16, gap_to_leader: 4 - index, interval: 2 - index / 2,
      meeting_key: 1, session_key: 1,
    }));
    const props = {
      drivers, intervals, pits: [],
      positions: [1, 16].map((driver_number, index) => ({
        date: new Date(sessionStartMs).toISOString(), driver_number, position: index + 1,
        meeting_key: 1, session_key: 1,
      })),
      laps: [1, 2, 3].map((number) => ({
        ...historyLap(number, (number - 1) * 60, 16), lap_duration: 60,
      })),
      sessionStartMs, sessionTimeMs: 120_000, showIntervalColumn: true,
    };
    const onSelectDriver = vi.fn();
    const { rerender } = render(<LiveTiming {...props} onSelectDriver={onSelectDriver} />);
    const gap = screen.getByRole("button", { name: "Gap for LEC: show lap history" });
    expect(gap).toHaveClass("justify-end");
    hoverTimingHistory(gap);
    const dialog = screen.getByRole("dialog", { name: "Gap history for LEC" });
    const groups = within(dialog).getAllByRole("rowgroup").slice(1);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent("Lap 2VERVER+3.000-1.000");
    expect(groups[1]).toHaveTextContent("Lap 1VERVER+4.000");
    expect(within(dialog).queryByText("Lap 3")).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.focus(screen.getByRole("button", { name: "Interval for LEC: show lap history" }));
    expect(screen.getByRole("dialog", { name: "Interval history for LEC" })).toHaveTextContent("-0.500");
    fireEvent.pointerDown(document.body);
    fireEvent.click(gap);
    expect(screen.getByRole("dialog", { name: "Gap history for LEC" })).toBeInTheDocument();
    expect(onSelectDriver).not.toHaveBeenCalled();
    act(() => useSettings.getState().setSetting("timingGapHistoryEnabled", false));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gap for LEC: show lap history" })).not.toBeInTheDocument();
    act(() => useSettings.getState().setSetting("timingGapHistoryEnabled", true));
    rerender(<LiveTiming {...props} sessionTimeMs={30_000} />);
    fireEvent.click(screen.getByRole("button", { name: "Gap for LEC: show lap history" }));
    expect(screen.getByText("No completed lap history yet.")).toBeInTheDocument();
    rerender(<LiveTiming {...props} sessionName="Practice 1" />);
    expect(screen.queryByRole("button", { name: "Gap for LEC: show lap history" })).not.toBeInTheDocument();
  });

  it.each(["Gap", "Interval"] as const)("shows per-lap reference team-colour bars in %s history", (mode) => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const date = (seconds: number) => new Date(sessionStartMs + seconds * 1000).toISOString();
    const referenceDriver: Driver = {
      ...drivers[0]!, driver_number: 44, name_acronym: "HAM", team_colour: "#00D2BE",
    };
    const props = {
      drivers: [...drivers, referenceDriver],
      positions: [
        { date: date(0), driver_number: 1, position: 1 },
        { date: date(0), driver_number: 16, position: 2 },
        { date: date(0), driver_number: 44, position: 3 },
        { date: date(90), driver_number: 44, position: 1 },
        { date: date(90), driver_number: 1, position: 3 },
      ].map((row) => ({ ...row, meeting_key: 1, session_key: 1 })),
      intervals: [50, 110].map((seconds) => ({
        date: date(seconds), driver_number: 16, gap_to_leader: 4, interval: 2,
        meeting_key: 1, session_key: 1,
      })),
      laps: [1, 2].map((number) => ({
        ...historyLap(number, (number - 1) * 60, 16), lap_duration: 60,
      })),
      pits: [], sessionStartMs, sessionTimeMs: 120_000, showIntervalColumn: true,
    };
    const { rerender } = render(<LiveTiming {...props} />);
    hoverTimingHistory(screen.getByRole("button", { name: `${mode} for LEC: show lap history` }));
    const dialog = screen.getByRole("dialog", { name: `${mode} history for LEC` });
    if (mode === "Gap") {
      const firstLap = within(dialog).getByRole("rowgroup", { name: "Lap 1" });
      const secondLap = within(dialog).getByRole("rowgroup", { name: "Lap 2" });
      expect(visibleText(firstLap, "VER").previousElementSibling).toHaveStyle({ background: "#3671C6" });
      expect(visibleText(secondLap, "HAM").previousElementSibling).toHaveStyle({ background: "#00D2BE" });

      rerender(<LiveTiming {...props} drivers={drivers} />);
      expect(visibleText(secondLap, "44").previousElementSibling).toHaveStyle({ background: "#888888" });
      rerender(<LiveTiming {...props} positions={[]} />);
      const reference = within(secondLap).getAllByRole("cell")[0]!;
      expect(reference).toHaveTextContent("—");
      expect(reference.querySelector("[aria-hidden]")).not.toBeInTheDocument();
      return;
    }
    const behindVer = within(dialog).getByRole("rowgroup", { name: "VER" });
    const behindHam = within(dialog).getByRole("rowgroup", { name: "HAM" });
    expect(behindVer).toHaveTextContent("Lap 1");
    expect(behindHam).toHaveTextContent("Lap 2");
    const fullTrend = within(dialog).getByRole("img", { name: "Interval trend by lap" });
    expect(fullTrend).toHaveTextContent("Lap 1: 2.000 seconds");
    expect(fullTrend).toHaveTextContent("Lap 2: 2.000 seconds");
    expect(fullTrend.compareDocumentPosition(within(dialog).getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(behindHam).getByRole("img", { name: "Interval trend behind HAM" })).toHaveTextContent("Lap 2: 2.000 seconds");
    expect(within(behindVer).getByRole("img", { name: "Interval trend behind VER" })).toHaveTextContent("Lap 1: 2.000 seconds");
    expect(within(dialog).queryByRole("rowgroup", { name: "Lap 1" })).not.toBeInTheDocument();
    expect(visibleText(behindVer, "VER").previousElementSibling).toHaveStyle({ background: "#3671C6" });
    expect(visibleText(behindHam, "HAM").previousElementSibling).toHaveStyle({ background: "#00D2BE" });

    rerender(<LiveTiming {...props} drivers={drivers} />);
    const unknownName = within(dialog).getByRole("rowgroup", { name: "44" });
    expect(visibleText(unknownName, "44").previousElementSibling).toHaveStyle({ background: "#888888" });
    rerender(<LiveTiming {...props} positions={[]} />);
    const unknown = within(dialog).getByRole("rowgroup", { name: "Unknown ahead" });
    expect(unknown).toHaveTextContent("—");
    expect(unknown).toHaveTextContent("Lap 1");
    expect(unknown).toHaveTextContent("Lap 2");
    expect(within(unknown).getByText("—", { selector: "span.text-muted" })).toBeInTheDocument();
  });

  it("adds a gap/interval trend with elapsed pit and safety-car annotations above the table", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const date = (seconds: number) => new Date(sessionStartMs + seconds * 1000).toISOString();
    const props = {
      drivers, positions: [],
      intervals: [50, 110, 170].map((seconds, index) => ({
        date: date(seconds), driver_number: 16, gap_to_leader: 4 - index,
        interval: 2 - index / 2, meeting_key: 1, session_key: 1,
      })),
      laps: [1, 2, 3].map((number) => ({
        ...historyLap(number, (number - 1) * 60, 16), lap_duration: 60,
      })),
      pits: [90, 140, 170].map((seconds) => ({
        date: date(seconds), driver_number: 16, lap_number: 2, stop_duration: 2,
        lane_duration: 22, pit_duration: null, meeting_key: 1, session_key: 1,
      })),
      raceControl: [{
        date: date(75), message: "SAFETY CAR DEPLOYED", category: "SafetyCar",
        flag: null, driver_number: null, scope: "Track", sector: null,
        lap_number: 2, qualifying_phase: null, meeting_key: 1, session_key: 1,
      }],
      sessionStartMs, sessionTimeMs: 150_000, showIntervalColumn: true,
    };
    const { rerender } = render(<LiveTiming {...props} />);
    hoverTimingHistory(screen.getByRole("button", { name: "Gap for LEC: show lap history" }));
    const dialog = screen.getByRole("dialog", { name: "Gap history for LEC" });
    const chart = within(dialog).getByRole("img", { name: "Gap trend by lap" });
    expect(chart.querySelectorAll("circle")).toHaveLength(2);
    expect(within(chart).getByText("Lap 2: 3.000 seconds", { selector: "title" })).toBeInTheDocument();
    expect(within(chart).getAllByText("Pit stop · lap 2", { selector: "title" })).toHaveLength(1);
    expect(within(chart).getByText("Safety car during laps 2–2", { selector: "title" })).toBeInTheDocument();
    expect(within(chart).queryByText("Lap 3: 2.000 seconds", { selector: "title" })).not.toBeInTheDocument();
    expect(chart.compareDocumentPosition(within(dialog).getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Interval for LEC: show lap history" }));
    const intervalDialog = screen.getByRole("dialog", { name: "Interval history for LEC" });
    expect(within(intervalDialog).getByRole("img", { name: "Interval trend by lap" })).toHaveTextContent("Lap 2: 1.500 seconds");
    fireEvent.click(within(intervalDialog).getByRole("button", { name: "Hide chart" }));
    expect(within(intervalDialog).queryByRole("img")).not.toBeInTheDocument();
    expect(intervalDialog).toHaveTextContent("1.500");
    fireEvent.click(within(intervalDialog).getByRole("button", { name: "Show chart" }));
    expect(within(intervalDialog).getByRole("img", { name: "Interval trend by lap" })).toBeInTheDocument();
    rerender(<LiveTiming {...props} sessionTimeMs={70_000} />);
    const earlier = screen.getByRole("img", { name: "Interval trend by lap" });
    expect(earlier.querySelectorAll("circle")).toHaveLength(1);
    expect(earlier.querySelectorAll("rect")).toHaveLength(0);
    expect(within(earlier).queryByText("Pit stop · lap 2", { selector: "title" })).not.toBeInTheDocument();
    rerender(<LiveTiming {...props} intervals={props.intervals.map((entry) => ({
      ...entry, gap_to_leader: "1 LAP", interval: "1 LAP",
    }))} />);
    expect(screen.queryByRole("img", { name: "Interval trend by lap" })).not.toBeInTheDocument();
    expect(screen.getAllByText("No numeric values to chart.")).toHaveLength(2);
    expect(within(screen.getByRole("dialog", { name: "Interval history for LEC" })).getAllByText("1 LAP")).toHaveLength(2);
  });

  it("shows position changes, passes and pits on hover/focus/tap without selecting the driver", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const date = (seconds: number) => new Date(sessionStartMs + seconds * 1000).toISOString();
    const onSelectDriver = vi.fn();
    const props = {
      drivers, intervals: [],
      grid: [{ driver_number: 16, position: 5, lap_duration: null, meeting_key: 1, session_key: 1 }],
      positions: [
        { date: date(0), driver_number: 16, position: 5, meeting_key: 1, session_key: 1 },
        { date: date(50), driver_number: 16, position: 3, meeting_key: 1, session_key: 1 },
        { date: date(110), driver_number: 16, position: 4, meeting_key: 1, session_key: 1 },
        { date: date(170), driver_number: 16, position: 1, meeting_key: 1, session_key: 1 },
      ],
      laps: [1, 2, 3].map((number) => ({
        ...historyLap(number, (number - 1) * 60, 16), lap_duration: 60,
      })),
      overtakes: [
        { date: date(40), overtaking_driver_number: 16, overtaken_driver_number: 1,
          position: 3, meeting_key: 1, session_key: 1 },
        { date: date(100), overtaking_driver_number: 1, overtaken_driver_number: 16,
          position: 3, meeting_key: 1, session_key: 1 },
        { date: date(170), overtaking_driver_number: 16, overtaken_driver_number: 1,
          position: 1, meeting_key: 1, session_key: 1 },
      ],
      pits: [{ date: date(90), driver_number: 16, lap_number: 2, stop_duration: 2,
        lane_duration: 22, pit_duration: null, meeting_key: 1, session_key: 1 }],
      sessionStartMs, sessionTimeMs: 120_000, onSelectDriver,
    };
    const { rerender } = render(<LiveTiming {...props} />);
    const trigger = screen.getByRole("button", { name: "Position change for LEC: show lap history" });
    hoverTimingHistory(trigger);
    const dialog = screen.getByRole("dialog", { name: "Position history for LEC" });
    expect(dialog).toHaveTextContent("Started P5");
    expect(dialog).toHaveTextContent("Now P4");
    expect(dialog).toHaveTextContent("Net +1");
    const groups = within(dialog).getAllByRole("rowgroup").slice(1);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent("Lap 2P4-1+1Pit stopPassed by VER");
    expect(groups[1]).toHaveTextContent("Lap 1P3+2+2Overtook VER");
    expect(within(dialog).queryByText("Lap 3")).not.toBeInTheDocument();
    expect(within(groups[1]).getAllByRole("cell")[1].firstChild).toHaveClass("text-green-fg");
    expect(within(groups[0]).getAllByRole("cell")[1].firstChild).toHaveClass("text-red-fg");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.focus(trigger);
    expect(screen.getByRole("dialog", { name: "Position history for LEC" })).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Position history for LEC" })).toBeInTheDocument();
    expect(onSelectDriver).not.toHaveBeenCalled();
    act(() => useSettings.getState().setSetting("timingPositionHistoryEnabled", false));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Position change for LEC: show lap history" })).not.toBeInTheDocument();
    act(() => useSettings.getState().setSetting("timingPositionHistoryEnabled", true));
    rerender(<LiveTiming {...props} sessionTimeMs={30_000} />);
    fireEvent.click(screen.getByRole("button", { name: "Position change for LEC: show lap history" }));
    expect(screen.getByText("No completed lap history yet.")).toBeInTheDocument();
    rerender(<LiveTiming {...props} sessionName="Qualifying" />);
    expect(screen.queryByRole("button", { name: "Position change for LEC: show lap history" })).not.toBeInTheDocument();
  });

  it("hides unchanged position-history laps without altering later gains or losses", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    const props = {
      drivers, intervals: [], pits: [],
      grid: [{ driver_number: 16, position: 5, lap_duration: null, meeting_key: 1, session_key: 1 }],
      positions: [
        { seconds: 0, position: 5 },
        { seconds: 50, position: 4 },
        { seconds: 170, position: 6 },
        { seconds: 290, position: 1 },
      ].map(({ seconds, position }) => ({
        date: new Date(sessionStartMs + seconds * 1000).toISOString(),
        driver_number: 16, position, meeting_key: 1, session_key: 1,
      })),
      laps: [1, 2, 3, 4, 5].map((number) => ({
        ...historyLap(number, (number - 1) * 60, 16), lap_duration: 60,
      })),
      sessionStartMs, sessionTimeMs: 240_000,
    };
    const { rerender } = render(<LiveTiming {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Position change for LEC: show lap history" }));
    const dialog = screen.getByRole("dialog", { name: "Position history for LEC" });
    const groups = within(dialog).getAllByRole("rowgroup").slice(1);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent("Lap 3P6-2-1");
    expect(groups[1]).toHaveTextContent("Lap 1P4+1+1");
    for (const lap of ["Lap 2", "Lap 4", "Lap 5"]) {
      expect(within(dialog).queryByRole("rowheader", { name: lap })).not.toBeInTheDocument();
    }
    expect(dialog).toHaveTextContent("Started P5Now P6Net -1");

    rerender(<LiveTiming {...props} positions={[props.positions[0], props.positions[3]]} />);
    expect(within(dialog).getByText("No recorded position changes in completed laps.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("table")).not.toBeInTheDocument();
    expect(dialog).toHaveTextContent("Started P5Now P5Net 0");
  });

  it("shows elapsed driver events on hover and preserves click selection", () => {
    mountRadioAudioHost();
    const onSelectDriver = vi.fn();
    const date = "2024-01-01T00:01:00Z";
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]} laps={[historyLap(10, 0)]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        sessionTimeMs={120_000}
        onSelectDriver={onSelectDriver}
        pits={[{
          date, driver_number: 1, lap_number: 10, meeting_key: 1,
          session_key: 1, stop_duration: 2.4, lane_duration: 23, pit_duration: null,
        }]}
        overtakes={[{
          date, overtaking_driver_number: 1, overtaken_driver_number: 16,
          position: 1, meeting_key: 1, session_key: 1,
        }, {
          date, overtaking_driver_number: 16, overtaken_driver_number: 1,
          position: 1, meeting_key: 1, session_key: 1,
        }]}
        raceControl={[{
          date, message: "CAR 1 (VER) INCIDENT NOTED",
          driver_number: 1, category: "Other", flag: null, lap_number: 10,
          meeting_key: 1, session_key: 1, scope: null, sector: null, qualifying_phase: null,
        }]}
        radios={[{
          date, driver_number: 1, meeting_key: 1, session_key: 1,
          recording_url: "https://example.com/radio.mp3",
        }, {
          date: "2024-01-01T00:03:00Z", driver_number: 1, meeting_key: 1, session_key: 1,
          recording_url: "https://example.com/future.mp3",
        }]}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Driver VER: show events" });
    hoverTimingHistory(trigger);
    const dialog = screen.getByRole("dialog", { name: "Events for VER" });
    const overtakesFilter = within(dialog).getByRole("button", { name: "Overtakes (2)" });
    expect(overtakesFilter).toHaveAttribute("aria-pressed", "false");
    expect(within(dialog).queryByText("Overtook")).not.toBeInTheDocument();
    fireEvent.click(overtakesFilter);
    expect(within(dialog).getByText("CAR 1 (VER) INCIDENT NOTED")).toBeInTheDocument();
    expect(within(dialog).getByText("Lap 10")).toBeInTheDocument();
    expect(within(dialog).getByText("Overtook")).toBeInTheDocument();
    expect(within(dialog).getByText("Passed by")).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button", { name: /Play team radio/ })).toHaveLength(1);
    expect(document.body.querySelector("audio")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /Play team radio/ }));
    const audio = document.body.querySelector("audio");
    expect(audio).toHaveAttribute("src", "https://example.com/radio.mp3");
    const stopButton = within(dialog).getByRole("button", { name: /Stop team radio/ });
    expect(stopButton).toHaveStyle({ width: "64px" });
    Object.defineProperty(audio, "duration", { configurable: true, value: 10 });
    Object.defineProperty(audio, "currentTime", { configurable: true, value: 5 });
    fireEvent.timeUpdate(audio!);
    expect(stopButton.querySelector("[data-progress]")).toHaveAttribute("data-progress", "50");
    fireEvent.error(audio!);
    expect(within(dialog).getByText("Recording unavailable")).toBeInTheDocument();
    const filters = within(dialog).getByRole("group", { name: "Filter driver events" });
    expect(within(filters).getByRole("button", { name: "Overtakes (2)" })).toHaveAttribute("aria-pressed", "true");
    const raceControlFilter = within(filters).getByRole("button", { name: "Race control (1)" });
    fireEvent.click(raceControlFilter);
    expect(raceControlFilter).toHaveAttribute("aria-pressed", "false");
    expect(within(dialog).queryByText("CAR 1 (VER) INCIDENT NOTED")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Overtook")).toBeInTheDocument();
    fireEvent.click(raceControlFilter);
    expect(within(dialog).getByText("CAR 1 (VER) INCIDENT NOTED")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /Play team radio/ }));
    expect(document.body.querySelector("audio")).not.toBeNull();
    const radioFilter = within(filters).getByRole("button", { name: "Radio (1)" });
    fireEvent.click(radioFilter);
    expect(document.body.querySelector("audio")).toBeNull();
    expect(within(dialog).queryByText("Team radio")).not.toBeInTheDocument();
    fireEvent.click(radioFilter);
    expect(document.body.querySelector("audio")).toBeNull();
    expect(within(dialog).getByRole("button", { name: /Play team radio/ })).toBeInTheDocument();
    expect(within(dialog).getAllByRole("button", { name: /Jump to/i }).length).toBeGreaterThan(0);
    expect(onSelectDriver).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    expect(onSelectDriver).toHaveBeenCalledExactlyOnceWith(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Events for VER" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close driver events" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.focus(trigger);
    expect(screen.getByRole("dialog", { name: "Events for VER" })).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    [87.453, "1:27:453"],
    [59.9996, "1:00:000"],
    [8.007, "8:007"],
  ])("formats driver-event lap time %s as %s", (duration, formatted) => {
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]} pits={[]}
        laps={[{ ...historyLap(1, 0), lap_duration: duration }]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")} sessionTimeMs={120_000}
      />,
    );
    hoverTimingHistory(screen.getByRole("button", { name: "Driver VER: show events" }));
    const dialog = screen.getByRole("dialog", { name: "Events for VER" });
    expect(within(dialog).getByText("Lap 1")).toBeInTheDocument();
    expect(within(dialog).getByText(formatted)).toBeInTheDocument();
    expect(within(dialog).queryByText(`Lap 1 · ${formatted}`)).not.toBeInTheDocument();
  });

  it("filters out empty lap groups and keeps the final available event type selected", () => {
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]} pits={[]}
        laps={[{ ...historyLap(1, 0), lap_duration: 60 }, historyLap(2, 70)]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")} sessionTimeMs={120_000}
        radios={[{
          date: "2024-01-01T00:01:35Z", driver_number: 1,
          meeting_key: 1, session_key: 1, recording_url: "https://example.com/radio.mp3",
        }]}
      />,
    );
    hoverTimingHistory(screen.getByRole("button", { name: "Driver VER: show events" }));
    const dialog = screen.getByRole("dialog", { name: "Events for VER" });
    const bestLaps = within(dialog).getByRole("button", { name: "Best laps (1)" });
    const radio = within(dialog).getByRole("button", { name: "Radio (1)" });
    fireEvent.click(bestLaps);
    expect(within(dialog).queryByText("Lap 1")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Lap 2")).toBeInTheDocument();
    fireEvent.click(radio);
    expect(radio).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByText("Team radio")).toBeInTheDocument();
    fireEvent.click(bestLaps);
    expect(within(dialog).getByText("Lap 1")).toBeInTheDocument();
  });

  it("starts each dialog from saved event choices without persisting local filter toggles", () => {
    useSettings.setState({ timingDriverHistoryDefaultFilters: ["overtake"] });
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]} pits={[]} laps={[]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")} sessionTimeMs={120_000}
        overtakes={[{
          date: "2024-01-01T00:01:00Z", overtaking_driver_number: 1,
          overtaken_driver_number: 16, position: 1, meeting_key: 1, session_key: 1,
        }]}
        radios={[{
          date: "2024-01-01T00:01:00Z", driver_number: 1,
          meeting_key: 1, session_key: 1, recording_url: "https://example.com/radio.mp3",
        }]}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Driver VER: show events" });
    hoverTimingHistory(trigger);
    let dialog = screen.getByRole("dialog", { name: "Events for VER" });
    expect(within(dialog).getByText("Overtook")).toBeInTheDocument();
    expect(within(dialog).queryByText("Team radio")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Radio (1)" }));
    expect(within(dialog).getByText("Team radio")).toBeInTheDocument();
    expect(useSettings.getState().timingDriverHistoryDefaultFilters).toEqual(["overtake"]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close driver events" }));
    hoverTimingHistory(trigger);
    dialog = screen.getByRole("dialog", { name: "Events for VER" });
    expect(within(dialog).queryByText("Team radio")).not.toBeInTheDocument();
  });

  it("keeps excluded events hidden when none of the default categories have events", () => {
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]} pits={[]} laps={[]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")} sessionTimeMs={120_000}
        overtakes={[{
          date: "2024-01-01T00:01:00Z", overtaking_driver_number: 1,
          overtaken_driver_number: 16, position: 1, meeting_key: 1, session_key: 1,
        }]}
      />,
    );
    hoverTimingHistory(screen.getByRole("button", { name: "Driver VER: show events" }));
    const dialog = screen.getByRole("dialog", { name: "Events for VER" });
    expect(within(dialog).getByText("No events match the selected filters")).toBeInTheDocument();
    expect(within(dialog).queryByText("Overtook")).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Overtakes (1)" }));
    expect(within(dialog).getByText("Overtook")).toBeInTheDocument();
  });

  it("disables driver history without disabling driver selection", () => {
    useSettings.setState({ timingDriverHistoryEnabled: false });
    const onSelectDriver = vi.fn();
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]} laps={[]} pits={[]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        sessionTimeMs={120_000} onSelectDriver={onSelectDriver}
      />,
    );
    expect(screen.queryByRole("button", { name: /show events/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByText("VER")[0]);
    expect(onSelectDriver).toHaveBeenCalledExactlyOnceWith(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("groups driver events by lap with one divider per group and a Session fallback", () => {
    render(
      <LiveTiming
        drivers={drivers} positions={[]} intervals={[]}
        laps={[historyLap(10, 10), historyLap(11, 90), historyLap(20, 0, 16)]}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")} sessionTimeMs={120_000}
        pits={[{
          date: "2024-01-01T00:01:00Z", driver_number: 1, lap_number: 10,
          meeting_key: 1, session_key: 1, stop_duration: 2.4,
          lane_duration: 23, pit_duration: null,
        }]}
        radios={[5, 70, 95, 180].map((seconds) => ({
          date: new Date(Date.parse("2024-01-01T00:00:00Z") + seconds * 1000).toISOString(),
          driver_number: 1, meeting_key: 1, session_key: 1,
          recording_url: "https://example.com/radio.mp3",
        }))}
      />,
    );
    hoverTimingHistory(screen.getByRole("button", { name: "Driver VER: show events" }));
    const dialog = screen.getByRole("dialog", { name: "Events for VER" });
    const lap11 = within(dialog).getByText("Lap 11");
    const lap10 = within(dialog).getByText("Lap 10");
    const session = within(dialog).getByText("Session");
    expect(lap11.compareDocumentPosition(lap10) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lap10.compareDocumentPosition(session) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(lap10.parentElement!).getAllByText("Team radio")).toHaveLength(1);
    expect(within(lap10.parentElement!).getByText("Stop 2.4")).toBeInTheDocument();
    expect(within(dialog).queryByText("Lap 20")).not.toBeInTheDocument();
    expect(within(dialog).getAllByText("Team radio")).toHaveLength(3);
  });

  it.each(["Pit count", "Tyres"])(
    "shows only the driver's elapsed pit stops from the %s cell",
    (label) => {
      const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
      const pit: Pit = {
        date: "2024-01-01T00:01:00Z",
        driver_number: 1,
        lap_number: 10,
        meeting_key: 1,
        session_key: 1,
        stop_duration: 2.4,
        lane_duration: 23.5,
        pit_duration: null,
      };
      const onSelectDriver = vi.fn();
      render(
        <LiveTiming
          drivers={drivers}
          positions={[]}
          intervals={[]}
          laps={[]}
          pitBattles={[{
            id: "battle-1-16-10",
            kind: label === "Pit count" ? "undercut" : "overcut",
            attacker: 1,
            defender: 16,
            firstStopper: 1,
            firstStopLap: 10,
            firstStopMs: 60_000,
            attackerDeficitS: 1.5,
            rivalStopLap: null,
            status: "pending",
            attackerAheadAfter: null,
            attackerGainS: null,
            resolvedMs: null,
            neutralised: false,
          }]}
          pits={[
            pit,
            { ...pit, driver_number: 16, lap_number: 11 },
            { ...pit, date: "2024-01-01T00:03:00Z", lap_number: 20 },
          ]}
          stints={[{
            compound: "HARD",
            driver_number: 1,
            lap_start: 11,
            lap_end: 30,
            stint_number: 2,
            tyre_age_at_start: 0,
            meeting_key: 1,
            session_key: 1,
          }]}
          sessionTimeMs={120_000}
          sessionStartMs={sessionStartMs}
          columnVisibility={{ tyre: true, pit: true }}
          onSelectDriver={onSelectDriver}
        />,
      );

      const trigger = screen.getByRole("button", {
        name: `${label} for VER: show pit stops`,
      });
      hoverTimingHistory(trigger);
      const dialog = screen.getByRole("dialog", { name: "Pit stops for VER" });
      expect(within(dialog).getByText("Lap 10")).toBeInTheDocument();
      expect(within(dialog).getByText("Stop 2.4")).toBeInTheDocument();
      expect(within(dialog).getByText("Lane 23.5")).toBeInTheDocument();
      expect(within(dialog).getByText("Stint 2 · L11–30")).toBeInTheDocument();
      expect(within(dialog).queryByText("Lap 11")).not.toBeInTheDocument();
      expect(within(dialog).queryByText("Lap 20")).not.toBeInTheDocument();
      expect(within(dialog).getByText(label === "Pit count" ? "Undercut on" : "Overcut on"))
        .toBeInTheDocument();
      expect(within(dialog).getByText("LEC still out")).toBeInTheDocument();
      expect(within(dialog).getByText("LEC")).toHaveStyle({ color: "#E8002D" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Close pit stops" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(onSelectDriver).not.toHaveBeenCalled();

      fireEvent.focus(trigger);
      expect(screen.getByRole("dialog", { name: "Pit stops for VER" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    },
  );

  it("shows an empty pit history and dismisses it on an outside press", () => {
    render(
      <LiveTiming
        drivers={drivers}
        positions={[]}
        intervals={[]}
        laps={[]}
        pits={[]}
        sessionTimeMs={0}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        columnVisibility={{ pit: true }}
      />,
    );
    hoverTimingHistory(screen.getByRole("button", { name: "Pit count for VER: show pit stops" }));
    expect(screen.getByText("No pit stops yet - scrub forward")).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("disables pit and tyre history while keeping cell contents visible", () => {
    useSettings.setState({ timingPitHistoryEnabled: false });
    render(
      <LiveTiming
        drivers={drivers}
        positions={[]}
        intervals={[]}
        laps={[]}
        pits={[]}
        sessionTimeMs={0}
        sessionStartMs={Date.parse("2024-01-01T00:00:00Z")}
        columnVisibility={{ tyre: true, pit: true }}
      />,
    );
    expect(screen.queryByRole("button", { name: /show pit stops/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getAllByText("0").length).toBeGreaterThan(0);
    useSettings.setState({ timingPitHistoryEnabled: true });
  });

  it("does not display a post-finish lap beyond the race total", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00Z");
    render(
      <LiveTiming
        drivers={drivers.slice(0, 1)}
        positions={[]}
        intervals={[]}
        pits={[]}
        laps={[{
          driver_number: 1,
          lap_number: 72,
          date_start: "2024-01-01T00:02:00Z",
          lap_duration: null,
        }] as Lap[]}
        sessionTimeMs={120_000}
        sessionStartMs={sessionStartMs}
        sessionName="Race"
        totalLapCount={71}
        columnVisibility={{ currentLap: true }}
      />,
    );

    expect(screen.getByText("71/71")).toBeInTheDocument();
  });

  it("covers no-sector-reference and dense hint paths", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const positions = [
      {
        driver_number: 1,
        position: 1,
        date: "2024-01-01T00:00:10.000Z",
      },
    ] as Position[];

    const { rerender } = render(
      <LiveTiming
        drivers={drivers}
        positions={positions}
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={sessionStartMs}
        dense={false}
      />,
    );

    expect(screen.getByText("First timed lap pending")).toBeInTheDocument();

    rerender(
      <LiveTiming
        drivers={drivers}
        positions={positions}
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={sessionStartMs}
        dense
        onSelectDriver={vi.fn()}
      />,
    );

    expect(screen.getAllByText("VER").length).toBeGreaterThan(0);
  });

  it("shows full surnames when enabled", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const positions = [
      {
        driver_number: 1,
        position: 1,
        date: "2024-01-01T00:00:10.000Z",
      },
      {
        driver_number: 16,
        position: 2,
        date: "2024-01-01T00:00:10.000Z",
      },
    ] as Position[];

    render(
      <LiveTiming
        drivers={drivers}
        positions={positions}
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={sessionStartMs}
        showFullLastName
      />,
    );

    expect(screen.getByText("Verstappen")).toBeInTheDocument();
    expect(screen.getByText("Leclerc")).toBeInTheDocument();
    expect(screen.getAllByText("VER").length).toBeGreaterThan(0);
  });

  it("covers populated race rows with select/pit/finished/telemetry", () => {
    const onSelectDriver = vi.fn();
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const carData = new Map<number, CarData>([
      [
        1,
        {
          brake: 5,
          date: "2024-01-01T00:00:12.000Z",
          driver_number: 1,
          drs: 12,
          meeting_key: 1,
          n_gear: 7,
          rpm: 12001,
          session_key: 1,
          speed: 301,
          throttle: 95,
        },
      ],
      [
        16,
        {
          brake: 75,
          date: "2024-01-01T00:00:12.000Z",
          driver_number: 16,
          drs: 8,
          meeting_key: 1,
          n_gear: 3,
          rpm: 9033,
          session_key: 1,
          speed: 123,
          throttle: 44,
        },
      ],
    ]);

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:00:10.000Z",
            },
            {
              driver_number: 16,
              position: 2,
              date: "2024-01-01T00:00:10.000Z",
            },
          ] as Position[]
        }
        intervals={
          [
            {
              driver_number: 1,
              date: "2024-01-01T00:00:10.000Z",
              gap_to_leader: 0,
              interval: null,
            },
            {
              driver_number: 16,
              date: "2024-01-01T00:00:10.000Z",
              gap_to_leader: 5.234,
              interval: 1.111,
            },
          ] as unknown as Interval[]
        }
        pits={
          [
            {
              date: "2024-01-01T00:01:45.000Z",
              driver_number: 16,
              lap_number: 1,
              meeting_key: 1,
              stop_duration: 2.4,
              lane_duration: 30,
              pit_duration: null,
              session_key: 1,
            },
          ] as Pit[]
        }
        laps={
          [
            {
              date_start: "2024-01-01T00:00:09.000Z",
              driver_number: 1,
              duration_sector_1: 29.5,
              duration_sector_2: 31.0,
              duration_sector_3: 30.1,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 90.6,
              lap_number: 1,
              meeting_key: 1,
              segments_sector_1: [2064, 2051],
              segments_sector_2: [2049],
              segments_sector_3: [1],
              session_key: 1,
              st_speed: null,
            },
            {
              date_start: "2024-01-01T00:00:09.000Z",
              driver_number: 16,
              duration_sector_1: 30.5,
              duration_sector_2: 31.8,
              duration_sector_3: 31.2,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 93.5,
              lap_number: 1,
              meeting_key: 1,
              segments_sector_1: [2051],
              segments_sector_2: [2049],
              segments_sector_3: [0],
              session_key: 1,
              st_speed: null,
            },
          ] as Lap[]
        }
        raceControl={
          [
            {
              category: "Investigation",
              date: "2024-01-01T00:00:10.500Z",
              driver_number: 1,
              flag: null,
              lap_number: 1,
              meeting_key: 1,
              message: "Car 1 under investigation for track limits",
              qualifying_phase: null,
              scope: null,
              sector: null,
              session_key: 1,
            },
            {
              category: "Penalty",
              date: "2024-01-01T00:00:10.700Z",
              driver_number: 16,
              flag: null,
              lap_number: 1,
              meeting_key: 1,
              message: "Car 16 time penalty 5 seconds",
              qualifying_phase: null,
              scope: null,
              sector: null,
              session_key: 1,
            },
            {
              category: "Incident",
              date: "2024-01-01T00:00:11.000Z",
              driver_number: 16,
              flag: null,
              lap_number: 1,
              meeting_key: 1,
              message: "Car 16 retired",
              qualifying_phase: null,
              scope: null,
              sector: null,
              session_key: 1,
            },
          ] as RaceControl[]
        }
        stints={
          [
            {
              compound: "MEDIUM",
              driver_number: 1,
              lap_end: 15,
              lap_start: 1,
              meeting_key: 1,
              session_key: 1,
              stint_number: 1,
              tyre_age_at_start: 0,
            },
            {
              compound: "SOFT",
              driver_number: 1,
              lap_end: 30,
              lap_start: 16,
              meeting_key: 1,
              session_key: 1,
              stint_number: 2,
              tyre_age_at_start: 0,
            },
          ] as Stint[]
        }
        grid={[
          {
            position: 2,
            driver_number: 1,
            lap_duration: 90.0,
            meeting_key: 1,
            session_key: 1,
          },
          {
            position: 1,
            driver_number: 16,
            lap_duration: 89.5,
            meeting_key: 1,
            session_key: 1,
          },
        ]}
        sessionTimeMs={120_000}
        sessionStartMs={sessionStartMs}
        sessionName="Race"
        totalLapCount={58}
        carData={carData}
        selectedDriver={1}
        compareDriver={16}
        onSelectDriver={onSelectDriver}
        chequeredMs={5_000}
      />,
    );

    expect(screen.getByText("LEAD")).toBeInTheDocument();
    expect(screen.queryByText("Interval")).not.toBeInTheDocument();
    expect(screen.getByText("+5.234")).toBeInTheDocument();
    expect(screen.queryByText("OL")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Finished" })).toHaveAttribute(
      "title",
      "Finished",
    );
    expect(screen.getByText("RET")).toBeInTheDocument();
    const investigationBadge = screen.getByLabelText("Under investigation");
    expect(investigationBadge).toBeInTheDocument();
    expect(screen.getByLabelText("Penalty issued")).toBeInTheDocument();
    fireEvent.mouseEnter(investigationBadge);
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Under investigation: Car 1 under investigation for track limits",
      ),
    ).toBeInTheDocument();
    expect(within(screen.getByRole("tooltip")).getByText("Under investigation"))
      .toBeInTheDocument();
    fireEvent.mouseLeave(investigationBadge);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.mouseEnter(screen.getByLabelText("Penalty issued"));
    expect(within(screen.getByRole("tooltip")).getByText("Penalty issued"))
      .toBeInTheDocument();
    expect(within(screen.getByRole("tooltip")).getByText("Penalty issued: Car 16 time penalty 5 seconds"))
      .toBeInTheDocument();
    expect(screen.getAllByText(/SPD|KMH|MPH/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByText("LEC")[0]!);
    expect(onSelectDriver).toHaveBeenCalledWith(16);
  });

  it("clears the pit badge after a session start or restart", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:00:10.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={
          [
            {
              date: "2024-01-01T00:00:50.000Z",
              driver_number: 1,
              lap_number: 1,
              meeting_key: 1,
              stop_duration: null,
              lane_duration: 30,
              pit_duration: null,
              session_key: 1,
            },
          ] as Pit[]
        }
        laps={[]}
        raceControl={
          [
            {
              category: "Session",
              date: "2024-01-01T00:00:47.000Z",
              driver_number: null,
              flag: null,
              lap_number: null,
              meeting_key: 1,
              message: "STANDING START",
              qualifying_phase: null,
              scope: "Track",
              sector: null,
              session_key: 1,
            },
          ] as RaceControl[]
        }
        sessionTimeMs={48_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    expect(screen.queryByText("PIT")).not.toBeInTheDocument();
  });

  it("shows the pit badge before the pit record's exit timestamp, not after", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    // Practice-style garage stay: OpenF1 stamps the record at pit exit (10:00)
    // with a 5-minute lane duration, so the car was in the pits 05:00–10:00.
    const pits = [
      {
        date: "2024-01-01T00:10:00.000Z",
        driver_number: 1,
        lap_number: 8,
        meeting_key: 1,
        stop_duration: null,
        lane_duration: 300,
        pit_duration: 300,
        session_key: 1,
      },
    ] as Pit[];
    const positions = [
      { driver_number: 1, position: 1, date: "2024-01-01T00:00:10.000Z" },
    ] as Position[];
    const renderAt = (sessionTimeMs: number) =>
      render(
        <LiveTiming
          drivers={drivers}
          positions={positions}
          intervals={[]}
          pits={pits}
          laps={[]}
          sessionName="Practice 1"
          sessionTimeMs={sessionTimeMs}
          sessionStartMs={sessionStartMs}
        />,
      );

    const { unmount } = renderAt(7 * 60_000);
    expect(screen.getByText("PIT")).toBeInTheDocument();
    unmount();

    renderAt(12 * 60_000);
    expect(screen.queryByText("PIT")).not.toBeInTheDocument();
  });

  it("shows mph and converted speed in imperial mode", () => {
    useSettings.setState({ metricSystem: "imperial" });

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:00:10.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        carData={
          new Map<number, CarData>([
            [
              1,
              {
                brake: 0,
                date: "2024-01-01T00:00:12.000Z",
                driver_number: 1,
                drs: 0,
                meeting_key: 1,
                n_gear: 7,
                rpm: 12001,
                session_key: 1,
                speed: 301,
                throttle: 95,
              },
            ],
          ])
        }
      />,
    );

    expect(screen.getAllByText(/mph/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText("187").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("187").some((value) =>
        value.closest("td")?.classList.contains("text-red"),
      ),
    ).toBe(true);
  });

  it("shows Q1 eliminations after Q1 is completed", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const fieldDrivers = Array.from({ length: 20 }, (_, i) => {
      const n = i + 1;
      return {
        driver_number: n,
        name_acronym: `D${String(n).padStart(2, "0")}`,
        full_name: `Driver ${n}`,
        team_colour: "3671C6",
      };
    }) as unknown as Driver[];

    const fieldPositions = Array.from({ length: 20 }, (_, i) => ({
      driver_number: i + 1,
      position: i + 1,
      date: "2024-01-01T00:09:50.000Z",
    })) as Position[];

    const fieldLaps = Array.from({ length: 20 }, (_, i) => {
      const n = i + 1;
      const lap = 80 + n;
      return {
        date_start: "2024-01-01T00:01:00.000Z",
        driver_number: n,
        duration_sector_1: 26 + n * 0.1,
        duration_sector_2: 26 + n * 0.1,
        duration_sector_3: 26 + n * 0.1,
        i1_speed: null,
        i2_speed: null,
        is_pit_out_lap: false,
        lap_duration: lap,
        lap_number: 1,
        meeting_key: 1,
        segments_sector_1: [2049],
        segments_sector_2: [2049],
        segments_sector_3: [2049],
        session_key: 1,
        st_speed: null,
      };
    }) as Lap[];

    render(
      <LiveTiming
        drivers={fieldDrivers}
        positions={fieldPositions}
        intervals={[]}
        pits={[]}
        laps={fieldLaps}
        raceControl={
          [
            {
              category: "Track Status",
              date: "2024-01-01T00:09:00.000Z",
              driver_number: 0,
              flag: null,
              lap_number: 0,
              meeting_key: 1,
              message: "Q2 STARTED",
              qualifying_phase: 2,
              scope: null,
              sector: null,
              session_key: 1,
            },
          ] as unknown as RaceControl[]
        }
        sessionName="Qualifying"
        sessionTimeMs={600_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("D01");
    expect(rows[2]).toHaveTextContent("D02");
    expect(rows[3]).toHaveTextContent("D03");
    expect(screen.getAllByTitle("Eliminated in Q1").length).toBe(5);
  });

  it("resets best and last lap for active drivers when a new qualifying part starts", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const fieldDrivers = Array.from({ length: 20 }, (_, i) => ({
      driver_number: i + 1,
      name_acronym: `D${String(i + 1).padStart(2, "0")}`,
      full_name: `Driver ${i + 1}`,
      team_colour: "3671C6",
    })) as unknown as Driver[];
    const makeLap = (
      driver: number,
      dateStart: string,
      lapNumber: number,
      duration: number,
    ) =>
      ({
        date_start: dateStart,
        driver_number: driver,
        duration_sector_1: 30,
        duration_sector_2: 30,
        duration_sector_3: duration - 60,
        i1_speed: null,
        i2_speed: null,
        is_pit_out_lap: false,
        lap_duration: duration,
        lap_number: lapNumber,
        meeting_key: 1,
        segments_sector_1: [],
        segments_sector_2: [],
        segments_sector_3: [],
        session_key: 1,
        st_speed: null,
      }) as unknown as Lap;

    const q1Laps = fieldDrivers.map((d, i) =>
      makeLap(d.driver_number, "2024-01-01T00:01:00.000Z", 1, 80 + i + 0.111),
    );
    // Driver 2 sets a Q2 lap; driver 1 has not completed one yet.
    const q2Laps = [makeLap(2, "2024-01-01T00:20:00.000Z", 2, 79.555)];

    render(
      <LiveTiming
        drivers={fieldDrivers}
        positions={[]}
        intervals={[]}
        pits={[]}
        laps={[...q1Laps, ...q2Laps]}
        raceControl={
          [
            {
              category: "Other",
              date: "2024-01-01T00:18:00.000Z",
              driver_number: null,
              flag: null,
              lap_number: null,
              meeting_key: 1,
              message: "Q2 STARTED",
              qualifying_phase: 2,
              scope: null,
              sector: null,
              session_key: 1,
            },
          ] as unknown as RaceControl[]
        }
        sessionName="Qualifying"
        sessionTimeMs={25 * 60_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("D02");
    expect(rows[1]).toHaveTextContent("1:19:555");
    expect(rows[1]).not.toHaveTextContent("1:21.111");
    const d01Row = rows.find((row) => row.textContent?.includes("D01"));
    expect(d01Row).not.toHaveTextContent("1:20.111");
    // Eliminated drivers keep their Q1 time.
    const d20Row = rows.find((row) => row.textContent?.includes("D20"));
    expect(d20Row).toHaveTextContent("1:39:111");
    expect(
      d20Row?.querySelector('[title="Eliminated in Q1"]'),
    ).toBeInTheDocument();
  });

  it("does not show elimination tags during Q1", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const fieldDrivers = Array.from({ length: 20 }, (_, i) => {
      const n = i + 1;
      return {
        driver_number: n,
        name_acronym: `D${String(n).padStart(2, "0")}`,
        full_name: `Driver ${n}`,
        team_colour: "3671C6",
      };
    }) as unknown as Driver[];

    const fieldPositions = Array.from({ length: 20 }, (_, i) => ({
      driver_number: i + 1,
      position: i + 1,
      date: "2024-01-01T00:04:50.000Z",
    })) as Position[];

    const fieldLaps = Array.from({ length: 20 }, (_, i) => {
      const n = i + 1;
      const lap = 80 + n;
      return {
        date_start: "2024-01-01T00:01:00.000Z",
        driver_number: n,
        duration_sector_1: 26 + n * 0.1,
        duration_sector_2: 26 + n * 0.1,
        duration_sector_3: 26 + n * 0.1,
        i1_speed: null,
        i2_speed: null,
        is_pit_out_lap: false,
        lap_duration: lap,
        lap_number: 1,
        meeting_key: 1,
        segments_sector_1: [2049],
        segments_sector_2: [2049],
        segments_sector_3: [2049],
        session_key: 1,
        st_speed: null,
      };
    }) as Lap[];

    render(
      <LiveTiming
        drivers={fieldDrivers}
        positions={fieldPositions}
        intervals={[]}
        pits={[]}
        laps={fieldLaps}
        raceControl={
          [
            {
              category: "Track Status",
              date: "2024-01-01T00:00:30.000Z",
              driver_number: 0,
              flag: null,
              lap_number: 0,
              meeting_key: 1,
              message: "Q1 STARTED",
              qualifying_phase: 1,
              scope: null,
              sector: null,
              session_key: 1,
            },
            {
              category: "Track Status",
              date: "2024-01-01T00:04:40.000Z",
              driver_number: 0,
              flag: null,
              lap_number: 0,
              meeting_key: 1,
              message: "Q1 CHEQUERED FLAG",
              qualifying_phase: 1,
              scope: null,
              sector: null,
              session_key: 1,
            },
          ] as unknown as RaceControl[]
        }
        sessionName="Qualifying"
        sessionTimeMs={250_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    expect(screen.queryByTitle("Eliminated in Q1")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Eliminated in Q2")).not.toBeInTheDocument();
  });

  it("highlights a row when a timed-session lap is just completed", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:00:11.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={
          [
            {
              date_start: "2024-01-01T00:00:00.000Z",
              driver_number: 1,
              duration_sector_1: 30,
              duration_sector_2: 30,
              duration_sector_3: 30,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 10,
              lap_number: 1,
              meeting_key: 1,
              segments_sector_1: [2049],
              segments_sector_2: [2049],
              segments_sector_3: [2049],
              session_key: 1,
              st_speed: null,
            },
          ] as Lap[]
        }
        sessionName="Practice 1"
        sessionTimeMs={11_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    const row = screen
      .getAllByRole("row")
      .find((candidate) => candidate.textContent?.includes("VER"));
    expect(row).toBeDefined();
    expect(row).toHaveClass("bg-purple-tint/55");
    expect(row).not.toHaveClass("ring-1");
  });

  it("highlights a personal-best (non-session-best) lap in green", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const baseLap = {
      driver_number: 1,
      duration_sector_1: 10,
      duration_sector_2: 10,
      duration_sector_3: 10,
      i1_speed: null,
      i2_speed: null,
      is_pit_out_lap: false,
      meeting_key: 1,
      segments_sector_1: [2049],
      segments_sector_2: [2049],
      segments_sector_3: [2049],
      session_key: 1,
      st_speed: null,
    };

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            { driver_number: 1, position: 1, date: "2024-01-01T00:00:41.000Z" },
            {
              driver_number: 16,
              position: 2,
              date: "2024-01-01T00:00:41.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={
          [
            // LEC sets the session-best lap first so VER's later improvement
            // is not also the fastest lap of the session.
            {
              ...baseLap,
              driver_number: 16,
              date_start: "2024-01-01T00:00:00.000Z",
              lap_duration: 9,
              lap_number: 1,
            },
            {
              ...baseLap,
              date_start: "2024-01-01T00:00:00.000Z",
              lap_duration: 12,
              lap_number: 1,
            },
            {
              ...baseLap,
              date_start: "2024-01-01T00:00:20.000Z",
              lap_duration: 10,
              lap_number: 2,
            },
          ] as Lap[]
        }
        sessionName="Practice 1"
        sessionTimeMs={30_100}
        sessionStartMs={sessionStartMs}
      />,
    );

    const row = screen
      .getAllByRole("row")
      .find((candidate) => candidate.textContent?.includes("VER"));
    expect(row).toBeDefined();
    expect(row).toHaveClass("bg-green-tint/45");
  });

  it("highlights a lap slower than the driver's personal best in yellow", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const baseLap = {
      driver_number: 1,
      duration_sector_1: 10,
      duration_sector_2: 10,
      duration_sector_3: 10,
      i1_speed: null,
      i2_speed: null,
      is_pit_out_lap: false,
      meeting_key: 1,
      segments_sector_1: [2049],
      segments_sector_2: [2049],
      segments_sector_3: [2049],
      session_key: 1,
      st_speed: null,
    };

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            { driver_number: 1, position: 1, date: "2024-01-01T00:00:41.000Z" },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={
          [
            {
              ...baseLap,
              date_start: "2024-01-01T00:00:00.000Z",
              lap_duration: 10,
              lap_number: 1,
            },
            {
              ...baseLap,
              date_start: "2024-01-01T00:00:20.000Z",
              lap_duration: 12,
              lap_number: 2,
            },
          ] as Lap[]
        }
        sessionName="Practice 1"
        sessionTimeMs={32_100}
        sessionStartMs={sessionStartMs}
      />,
    );

    const row = screen
      .getAllByRole("row")
      .find((candidate) => candidate.textContent?.includes("VER"));
    expect(row).toBeDefined();
    expect(row).toHaveClass("bg-yellow-tint/50");
  });

  it("derives timed-session intervals from the car ahead", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const timedDrivers = [
      ...drivers,
      {
        driver_number: 63,
        name_acronym: "RUS",
        full_name: "George Russell",
        team_colour: "00D2BE",
      },
    ] as unknown as Driver[];

    render(
      <LiveTiming
        drivers={timedDrivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:01:40.000Z",
            },
            {
              driver_number: 16,
              position: 2,
              date: "2024-01-01T00:01:40.000Z",
            },
            {
              driver_number: 63,
              position: 3,
              date: "2024-01-01T00:01:40.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={
          [
            {
              date_start: "2024-01-01T00:00:00.000Z",
              driver_number: 1,
              duration_sector_1: 30,
              duration_sector_2: 30,
              duration_sector_3: 30,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 90,
              lap_number: 1,
              meeting_key: 1,
              segments_sector_1: [2049],
              segments_sector_2: [2049],
              segments_sector_3: [2049],
              session_key: 1,
              st_speed: null,
            },
            {
              date_start: "2024-01-01T00:00:00.000Z",
              driver_number: 16,
              duration_sector_1: 30.4,
              duration_sector_2: 30.4,
              duration_sector_3: 30.4,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 91.2,
              lap_number: 1,
              meeting_key: 1,
              segments_sector_1: [2049],
              segments_sector_2: [2049],
              segments_sector_3: [2049],
              session_key: 1,
              st_speed: null,
            },
            {
              date_start: "2024-01-01T00:00:00.000Z",
              driver_number: 63,
              duration_sector_1: 31,
              duration_sector_2: 31,
              duration_sector_3: 31,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 93,
              lap_number: 1,
              meeting_key: 1,
              segments_sector_1: [2049],
              segments_sector_2: [2049],
              segments_sector_3: [2049],
              session_key: 1,
              st_speed: null,
            },
          ] as Lap[]
        }
        sessionName="Practice 1"
        sessionTimeMs={100_000}
        sessionStartMs={sessionStartMs}
        showIntervalColumn
      />,
    );

    expect(screen.getByText("Interval")).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(rows[2]).toHaveTextContent("LEC");
    expect(rows[2]).toHaveTextContent("+1.200");
    expect(rows[3]).toHaveTextContent("RUS");
    expect(rows[3]).toHaveTextContent("+3.000");
    expect(rows[3]).toHaveTextContent("+1.800");
  });

  it("ranks timed sessions on undeleted laps completed by the flag", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const at = (sec: number) => new Date(sessionStartMs + sec * 1000).toISOString();
    const timedLap = (
      driver_number: number,
      lap_number: number,
      startSec: number,
      lap_duration: number,
    ) =>
      ({
        date_start: at(startSec),
        driver_number,
        duration_sector_1: null,
        duration_sector_2: null,
        duration_sector_3: null,
        lap_duration,
        lap_number,
      }) as unknown as Lap;

    render(
      <LiveTiming
        drivers={drivers}
        positions={[]}
        intervals={[]}
        pits={[]}
        laps={[
          // VER: 1:30.000 deleted, then a lap in progress at the flag.
          timedLap(1, 1, 0, 90),
          timedLap(1, 2, 90, 100),
          // LEC: crosses just after the flag; the next lap is a cool-down.
          timedLap(16, 1, 0, 91.2),
          timedLap(16, 2, 91.2, 85),
        ]}
        raceControl={
          [
            {
              date: at(90.5),
              category: "Flag",
              flag: "CHEQUERED",
              message: "CHEQUERED FLAG",
            },
            {
              date: at(95),
              category: "Other",
              flag: null,
              message:
                "CAR 1 (VER) TIME 1:30.000 DELETED - TRACK LIMITS AT TURN 12 LAP 2 13:01:30",
            },
          ] as unknown as RaceControl[]
        }
        sessionName="Practice 1"
        sessionTimeMs={200_000}
        sessionStartMs={sessionStartMs}
        chequeredMs={90_500}
      />,
    );

    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("LEC");
    expect(rows[1]).toHaveTextContent("1:31:200");
    expect(rows[2]).toHaveTextContent("VER");
    expect(rows[2]).toHaveTextContent("1:40:000");
    expect(screen.getAllByRole("img", { name: "Finished" })).toHaveLength(2);
  });

  it("shows race-session interval values only when enabled", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:00:10.000Z",
            },
            {
              driver_number: 16,
              position: 2,
              date: "2024-01-01T00:00:10.000Z",
            },
          ] as Position[]
        }
        intervals={
          [
            {
              driver_number: 1,
              date: "2024-01-01T00:00:10.000Z",
              gap_to_leader: 0,
              interval: null,
            },
            {
              driver_number: 16,
              date: "2024-01-01T00:00:10.000Z",
              gap_to_leader: 5.234,
              interval: 1.111,
            },
          ] as unknown as Interval[]
        }
        pits={[]}
        laps={[]}
        sessionName="Race"
        sessionTimeMs={20_000}
        sessionStartMs={sessionStartMs}
        showIntervalColumn
      />,
    );

    expect(screen.getByText("Interval")).toBeInTheDocument();
    expect(screen.getByText("+1.111")).toBeInTheDocument();
  });

  it("marks all drivers referenced in a multi-car noted incident", () => {
    const sessionStartMs = Date.parse("2024-01-01T15:00:00.000Z");
    const incidentDrivers = [
      {
        driver_number: 44,
        name_acronym: "HAM",
        full_name: "Lewis Hamilton",
        team_colour: "00D2BE",
      },
      {
        driver_number: 63,
        name_acronym: "RUS",
        full_name: "George Russell",
        team_colour: "00D2BE",
      },
    ] as unknown as Driver[];

    render(
      <LiveTiming
        drivers={incidentDrivers}
        positions={
          [
            {
              driver_number: 44,
              position: 1,
              date: "2024-01-01T15:04:20.000Z",
            },
            {
              driver_number: 63,
              position: 2,
              date: "2024-01-01T15:04:20.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={[]}
        raceControl={
          [
            {
              category: "Incident",
              date: "2024-01-01T15:04:29.000Z",
              driver_number: null,
              flag: null,
              lap_number: 6,
              meeting_key: 1,
              message:
                "TURN 6 INCIDENT INVOLVING CARS 44 (HAM) AND 63 (RUS) NOTED - CAUSING A COLLISION",
              qualifying_phase: null,
              scope: null,
              sector: null,
              session_key: 1,
            },
          ] as unknown as RaceControl[]
        }
        sessionName="Race"
        sessionTimeMs={4 * 60_000 + 35_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    expect(screen.getAllByLabelText("Under investigation").length).toBe(2);
    expect(screen.queryByText("PIT")).not.toBeInTheDocument();
  });

  it("clears the warning marker once a penalty is served", () => {
    const sessionStartMs = Date.parse("2024-01-01T15:00:00.000Z");
    const incidentDrivers = [
      {
        driver_number: 44,
        name_acronym: "HAM",
        full_name: "Lewis Hamilton",
        team_colour: "00D2BE",
      },
    ] as unknown as Driver[];

    render(
      <LiveTiming
        drivers={incidentDrivers}
        positions={
          [
            {
              driver_number: 44,
              position: 1,
              date: "2024-01-01T15:04:20.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={[]}
        raceControl={
          [
            {
              category: "Incident",
              date: "2024-01-01T15:04:29.000Z",
              driver_number: 44,
              flag: null,
              lap_number: 6,
              meeting_key: 1,
              message:
                "TURN 6 INCIDENT INVOLVING CAR 44 (HAM) NOTED - CAUSING A COLLISION",
              qualifying_phase: null,
              scope: null,
              sector: null,
              session_key: 1,
            },
            {
              category: "Penalty",
              date: "2024-01-01T15:06:00.000Z",
              driver_number: 44,
              flag: null,
              lap_number: 8,
              meeting_key: 1,
              message: "CAR 44 TIME PENALTY SERVED",
              qualifying_phase: null,
              scope: null,
              sector: null,
              session_key: 1,
            },
          ] as unknown as RaceControl[]
        }
        sessionName="Race"
        sessionTimeMs={6 * 60_000 + 5_000}
        sessionStartMs={sessionStartMs}
      />,
    );

    expect(
      screen.queryByLabelText("Under investigation"),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Penalty issued")).not.toBeInTheDocument();
  });

  it("aligns telemetry readouts with their column headers", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:00:10.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={sessionStartMs}
        carData={
          new Map<number, CarData>([
            [
              1,
              {
                brake: 0,
                date: "2024-01-01T00:00:12.000Z",
                driver_number: 1,
                drs: 12,
                meeting_key: 1,
                n_gear: 7,
                rpm: 12001,
                session_key: 1,
                speed: 301,
                throttle: 95,
              },
            ],
          ])
        }
      />,
    );

    const table = screen.getByRole("table");
    expect(table.className).toContain("min-w-[70rem]");

    expect(screen.getByText("Speed").closest("th")?.className).toContain(
      "w-[3rem]",
    );
    expect(screen.getByText("Gear").closest("th")?.className).toContain("w-8");

    const rpmHeader = screen.getAllByText("RPM")[0]?.closest("th");
    expect(rpmHeader?.className).toContain("hidden");
    expect(rpmHeader?.className).toContain("lg:table-cell");
    expect(rpmHeader?.className).toContain("w-[3.5rem]");

    expect(screen.getByText("Thr/Brk").closest("th")?.className).toContain(
      "w-[6rem]",
    );
    expect(screen.getAllByText("DRS")[0]?.closest("th")?.className).toContain(
      "w-[3rem]",
    );
    const gear = screen.getByTitle("Gear 7");
    const rpm = screen.getByRole("img", { name: "12001 rpm" });
    const pedals = screen.getByRole("img", { name: "Throttle 95%, brake 0%" });
    for (const [readout, alignment] of [
      [gear, "text-center"],
      [rpm, "text-right"],
      [pedals, "text-center"],
    ] as const) {
      expect(readout.parentElement).toHaveClass("inline-flex");
      expect(readout.closest("td")).toHaveClass(alignment);
    }
    expect(rpm.firstElementChild).toHaveClass("justify-end");
  });

  it("keeps the alerts column compact", () => {
    render(
      <LiveTiming
        drivers={drivers}
        positions={[]}
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
      />,
    );

    const alertsHeader = screen.getByRole("columnheader", { name: "Alerts" });
    expect(alertsHeader.className).toContain("w-[1.5rem]");
    expect(alertsHeader.className).toContain("lg:w-[1.75rem]");
    expect(alertsHeader).toHaveTextContent("!");
  });

  it("keeps the original alerts column design on the leaderboard", () => {
    render(
      <LiveTiming
        drivers={drivers}
        positions={[]}
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
        fullWidthTable
      />,
    );

    const alertsHeader = screen.getByRole("columnheader", { name: "Alerts" });
    expect(alertsHeader.className).toContain("w-[2rem]");
    expect(alertsHeader.className).toContain("lg:w-[2.25rem]");
    expect(alertsHeader).toHaveTextContent("Alerts");
  });

  it("applies compact telemetry column width classes", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:00:10.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={[]}
        sessionTimeMs={20_000}
        sessionStartMs={sessionStartMs}
        compactDriverColumn
        carData={
          new Map<number, CarData>([
            [
              1,
              {
                brake: 0,
                date: "2024-01-01T00:00:12.000Z",
                driver_number: 1,
                drs: 12,
                meeting_key: 1,
                n_gear: 7,
                rpm: 12001,
                session_key: 1,
                speed: 301,
                throttle: 95,
              },
            ],
          ])
        }
      />,
    );

    const table = screen.getByRole("table");
    expect(table.className).toContain("min-w-[62rem]");
    expect(screen.getByText("Thr/Brk").closest("th")?.className).toContain(
      "w-[5rem]",
    );
    expect(
      screen.getAllByRole("img", { name: "Throttle 95%, brake 0%" }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("95").length).toBeGreaterThan(0);
    expect(screen.getAllByText("DRS")[0]?.closest("th")?.className).toContain(
      "w-[2.5rem]",
    );
  });

  it.each([
    {
      drs: 12,
      drsColumn: true,
      width: "w-[12rem]",
      hasDrs: true,
      speed: 301,
      speedClass: "text-red",
    },
    {
      drs: 8,
      drsColumn: true,
      width: "w-[12rem]",
      hasDrs: true,
      speed: 300,
      speedClass: "text-fg",
    },
    {
      drs: null,
      drsColumn: true,
      width: "w-[10rem]",
      hasDrs: false,
      speed: 301,
      speedClass: "text-red",
    },
    {
      drs: 12,
      drsColumn: false,
      width: "w-[10rem]",
      hasDrs: false,
      speed: 301,
      speedClass: "text-red",
    },
  ])(
    "sizes the combined telemetry column to $width when drs=$drs and drs column=$drsColumn",
    ({ drs, drsColumn, width, hasDrs, speed, speedClass }) => {
      render(
        <LiveTiming
          drivers={drivers}
          positions={
            [
              {
                driver_number: 1,
                position: 1,
                date: "2024-01-01T00:00:10.000Z",
              },
            ] as Position[]
          }
          intervals={[]}
          pits={[]}
          laps={[]}
          sessionTimeMs={20_000}
          sessionStartMs={Date.parse("2024-01-01T00:00:00.000Z")}
          combinedTelemetryColumn
          columnVisibility={{ drs: drsColumn }}
          carData={
            new Map<number, CarData>([
              [
                1,
                {
                  brake: 0,
                  date: "2024-01-01T00:00:12.000Z",
                  driver_number: 1,
                  drs,
                  meeting_key: 1,
                  n_gear: 7,
                  rpm: 12001,
                  session_key: 1,
                  speed,
                  throttle: 95,
                },
              ],
            ])
          }
        />,
      );

      const header = screen.getByText("Telemetry").closest("th");
      expect(header?.className).toContain(width);
      expect(header?.textContent?.includes("DRS")).toBe(hasDrs);
      expect(
        screen.getAllByText(String(speed)).some((value) =>
          value.classList.contains(speedClass),
        ),
      ).toBe(true);
      expect(
        screen.getByRole("img", { name: "12001 rpm" }),
      ).toBeInTheDocument();
      expect(screen.queryAllByTitle(/^DRS (open|eligible|closed)/).length > 0).toBe(
        hasDrs,
      );
      if (drs === 8) {
        expect(
          screen.getAllByTitle("DRS eligible (raw value 8)").length,
        ).toBeGreaterThan(0);
      }
    },
  );

  it("shows throttle and brake percentages like the track-map HUD", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const car = (
      driver_number: number,
      throttle: number,
      brake: number,
    ): CarData => ({
      brake,
      date: "2024-01-01T00:00:12.000Z",
      driver_number,
      drs: 0,
      meeting_key: 1,
      n_gear: 7,
      rpm: 11000,
      session_key: 1,
      speed: 280,
      throttle,
    });
    const props = {
      drivers,
      positions: [
        { driver_number: 1, position: 1, date: "2024-01-01T00:00:10.000Z" },
        { driver_number: 16, position: 2, date: "2024-01-01T00:00:10.000Z" },
      ] as Position[],
      intervals: [],
      pits: [],
      laps: [],
      sessionTimeMs: 20_000,
      sessionStartMs,
    };

    const { rerender } = render(
      <LiveTiming
        {...props}
        carData={
          new Map<number, CarData>([
            [1, car(1, 100, 0)],
            [16, car(16, 0, 100)],
          ])
        }
      />,
    );

    expect(screen.getAllByText("Thr").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Brk").length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("img", { name: "Throttle 0%, brake 100%" }).length,
    ).toBeGreaterThan(0);

    rerender(
      <LiveTiming
        {...props}
        carData={new Map<number, CarData>([[1, car(1, 5, 0)]])}
      />,
    );

    expect(
      screen.getAllByRole("img", { name: "Throttle 5%, brake 0%" }).length,
    ).toBeGreaterThan(0);
  });

  describe("gap trend colours", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");
    const GREEN = "rgb(63, 211, 90)";
    const RED = "rgb(255, 82, 82)";
    const props = {
      drivers,
      positions: [
        { driver_number: 1, position: 1, date: "2024-01-01T00:00:01.000Z" },
        { driver_number: 16, position: 2, date: "2024-01-01T00:00:01.000Z" },
      ] as Position[],
      intervals: [
        {
          driver_number: 16,
          gap_to_leader: 2,
          interval: null,
          date: "2024-01-01T00:00:10.000Z",
        },
        {
          driver_number: 16,
          gap_to_leader: 1.5,
          interval: null,
          date: "2024-01-01T00:00:12.000Z",
        },
      ] as unknown as Interval[],
      pits: [] as Pit[],
      laps: [] as Lap[],
      sessionStartMs,
    };
    const toneOf = (text: string) => {
      let node: HTMLElement | null = screen.getAllByText(text)[0] ?? null;
      while (node) {
        if (node.style?.color) return node.style.color;
        node = node.parentElement;
      }
      return "";
    };

    afterEach(() => {
      vi.useRealTimers();
    });

    it("colours a shrinking gap green during playback, then fades", () => {
      vi.useFakeTimers();
      const { rerender } = render(
        <LiveTiming {...props} sessionTimeMs={11_000} />,
      );
      expect(toneOf("+2.000")).toBe("");

      rerender(<LiveTiming {...props} sessionTimeMs={13_000} />);
      expect(toneOf("+1.500")).toBe(GREEN);

      act(() => {
        vi.advanceTimersByTime(6_000);
      });
      expect(toneOf("+1.500")).toBe("");
    });

    it("does not colour cells when scrubbing backwards", () => {
      const { rerender } = render(
        <LiveTiming {...props} sessionTimeMs={13_000} />,
      );
      rerender(<LiveTiming {...props} sessionTimeMs={11_000} />);
      // The gap grew only because the playhead went back in time.
      expect(toneOf("+2.000")).not.toBe(RED);
      expect(toneOf("+2.000")).toBe("");
    });

    it("does not colour cells after a large forward jump", () => {
      const { rerender } = render(
        <LiveTiming {...props} sessionTimeMs={1_000} />,
      );
      rerender(<LiveTiming {...props} sessionTimeMs={11_000} />);
      rerender(<LiveTiming {...props} sessionTimeMs={60_000} />);
      expect(toneOf("+1.500")).toBe("");
    });

    it("clears existing colours on a seek", () => {
      const { rerender } = render(
        <LiveTiming {...props} sessionTimeMs={11_000} />,
      );
      rerender(<LiveTiming {...props} sessionTimeMs={13_000} />);
      expect(toneOf("+1.500")).toBe(GREEN);

      rerender(<LiveTiming {...props} sessionTimeMs={600_000} />);
      expect(toneOf("+1.500")).toBe("");
    });
  });

  it("renders last lap after best lap and respects column visibility", () => {
    const sessionStartMs = Date.parse("2024-01-01T00:00:00.000Z");

    render(
      <LiveTiming
        drivers={drivers}
        positions={
          [
            {
              driver_number: 1,
              position: 1,
              date: "2024-01-01T00:02:00.000Z",
            },
          ] as Position[]
        }
        intervals={[]}
        pits={[]}
        laps={
          [
            {
              date_start: "2024-01-01T00:00:00.000Z",
              driver_number: 1,
              duration_sector_1: 30,
              duration_sector_2: 30,
              duration_sector_3: 30,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 95,
              lap_number: 1,
              meeting_key: 1,
              segments_sector_1: [2049],
              segments_sector_2: [2049],
              segments_sector_3: [2049],
              session_key: 1,
              st_speed: null,
            },
            {
              date_start: "2024-01-01T00:01:40.000Z",
              driver_number: 1,
              duration_sector_1: 29,
              duration_sector_2: 29,
              duration_sector_3: 29,
              i1_speed: null,
              i2_speed: null,
              is_pit_out_lap: false,
              lap_duration: 87,
              lap_number: 2,
              meeting_key: 1,
              segments_sector_1: [2049],
              segments_sector_2: [2049],
              segments_sector_3: [2049],
              session_key: 1,
              st_speed: null,
            },
          ] as Lap[]
        }
        sessionTimeMs={130_000}
        sessionStartMs={sessionStartMs}
        carData={
          new Map<number, CarData>([
            [
              1,
              {
                brake: 0,
                date: "2024-01-01T00:02:05.000Z",
                driver_number: 1,
                drs: 12,
                meeting_key: 1,
                n_gear: 8,
                rpm: 12000,
                session_key: 1,
                speed: 300,
                throttle: 98,
              },
            ],
          ])
        }
        columnVisibility={{
          currentLap: false,
          gear: false,
          rpm: false,
        }}
      />,
    );

    const headers = screen
      .getAllByRole("columnheader")
      .map((header) => header.textContent?.replace(/\s+/g, " ").trim());
    expect(headers).toContain("Best Lap");
    expect(headers).toContain("Last Lap");
    expect(headers.indexOf("Best Lap")).toBeLessThan(
      headers.indexOf("Last Lap"),
    );
    expect(screen.getAllByText("1:35:000").length).toBeGreaterThan(0);
    expect(screen.queryByText("Lap")).not.toBeInTheDocument();
    expect(screen.queryByText("Gear")).not.toBeInTheDocument();
  });
});

function visibleText(scope: HTMLElement, text: string): HTMLElement {
  const match = within(scope).getAllByText(text).find((el: HTMLElement) => !el.closest("[aria-hidden]"));
  if (!match) throw new Error(`No visible ${text}`);
  return match;
}
