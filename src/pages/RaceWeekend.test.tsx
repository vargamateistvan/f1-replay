import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/endpoints";
import { OpenF1Error } from "@/api/client";
import type { Driver, Lap, Location, RaceControl, Session, Weather } from "@/api/types";
import { TOUR_VERSION } from "@/constants";
import * as motion from "@/lib/motion";
import { useSettings } from "@/stores/settings";
import { startClock, stopClock, useTimeline } from "@/timeline/clock";
import { startLightsWindow } from "@/timeline/startLights";
import { locationChunkIndexFor } from "@/hooks/useLocationChunks";
import { lapsQueryKey } from "@/hooks/queryKeys";
import * as media from "@/hooks/useMediaQuery";
import * as map3dAvailability from "@/components/TrackMap3D/availability";
import { CommentaryPanels } from "@/components/CommentaryPanels/CommentaryPanels";
import { hoverTimingHistory } from "@/components/LiveTiming/timingHistoryHoverTest";
import RaceWeekend from "./RaceWeekend";

vi.mock("@/components/TrackMap/TrackMap", () => ({
  TrackMap: ({ pitLaneStatus, showFocusedHud, focusedTelemetryOverlay, pitRejoinGaps, showPitProjection, showPitNowWidget }: {
    pitLaneStatus?: { exit: string } | null;
    showFocusedHud?: boolean;
    focusedTelemetryOverlay?: ReactNode;
    pitRejoinGaps?: ReadonlyMap<number, number> | null;
    showPitProjection?: boolean;
    showPitNowWidget?: boolean;
  }) => (
    <div data-pit-status={pitLaneStatus?.exit ?? "none"} data-pit-gaps={pitRejoinGaps?.size ?? 0}
      data-pit-projection={showPitProjection} data-pit-widget={showPitNowWidget}>
      Track preview
      {focusedTelemetryOverlay && <div data-testid="map-telemetry-overlay">{focusedTelemetryOverlay}</div>}
      {showFocusedHud && <span>Map overlay telemetry</span>}
    </div>
  ),
}));
vi.mock("@/components/TrackRing/TrackRing", () => ({
  TrackRing: ({ lapLabel, countdownMs, showFocusedHud, focusedTelemetryOverlay }: {
    lapLabel?: string | null;
    countdownMs?: number | null;
    showFocusedHud?: boolean;
    focusedTelemetryOverlay?: ReactNode;
  }) => (
    <div data-testid="ring-lap-counter" data-countdown={countdownMs ?? undefined}>
      {lapLabel}
      {focusedTelemetryOverlay && <div data-testid="map-telemetry-overlay">{focusedTelemetryOverlay}</div>}
      {showFocusedHud && <span>Map overlay telemetry</span>}
    </div>
  ),
}));
vi.mock("@/components/LiveTiming/LiveTiming", () => ({
  default: () => <div>Timing panel</div>,
}));
vi.mock("@/components/LapChart/LapChart", () => ({
  LapChart: () => <div>Lap chart panel</div>,
}));
vi.mock("@/components/FocusedTelemetry/FocusedTelemetry", () => ({
  FocusedTelemetry: ({
    driver,
    layout,
  }: {
    driver: { name_acronym: string } | null;
    layout?: string;
  }) => <div data-testid="focused-telemetry" data-layout={layout}>{driver?.name_acronym}</div>,
}));
vi.mock("@/components/TrackMap3D/availability", () => ({
  isMap3dAvailable: vi.fn(() => false),
}));
vi.mock("@/components/TrackMap3D/TrackMap3D", () => ({
  TrackMap3D: () => <div>3D track preview</div>,
}));
vi.mock("@/components/AppTour/AppTour", () => ({
  AppTour: () => <div>Optional guided tour</div>,
}));
vi.mock("@/components/CommentaryPanels/CommentaryPanels", () => ({
  CommentaryPanels: vi.fn(() => <div>Commentary feed</div>),
}));

const session: Session = {
  session_key: 123, meeting_key: 456, session_name: "Race", session_type: "Race",
  date_start: "2024-01-01T12:00:00Z", date_end: "2024-01-01T14:00:00Z",
  circuit_key: 63, circuit_short_name: "Sakhir", country_key: 1,
  country_code: "BRN", country_name: "Bahrain", location: "Sakhir",
  gmt_offset: "+03:00", year: 2024, is_cancelled: false,
};

describe("progressive replay startup", () => {
  let client: QueryClient;

  beforeEach(() => {
    vi.mocked(CommentaryPanels).mockImplementation(() => <div>Commentary feed</div>);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["sessions", 456], [session]);
    useTimeline.getState().reset();
    useSettings.setState({
      tourSeenVersion: TOUR_VERSION, isTourOpen: false, isOpen: false,
      replayWelcomeSeen: false,
      isHelpOpen: false, mapViewMode: "2d", trackerTimingTelemetry: false,
      trackerTimingMobileCarData: false, leaderboardTelemetry: false,
      mapShowPitLaneStatus: false,
      mapShowPitRejoin: true, mapShowPitNowWidget: true,
      catchupSummaryEnabled: true, toastsEnabled: true,
    });
    vi.spyOn(motion, "motionEnabled").mockReturnValue(false);
    vi.spyOn(api, "sessions").mockResolvedValue([session]);
    vi.spyOn(api, "drivers").mockResolvedValue([]);
    vi.spyOn(api, "positions").mockResolvedValue([]);
    vi.spyOn(api, "intervals").mockResolvedValue([]);
    vi.spyOn(api, "laps").mockResolvedValue([]);
    vi.spyOn(api, "raceControl").mockResolvedValue([]);
    vi.spyOn(api, "locationWindow").mockResolvedValue([]);
    vi.spyOn(api, "stints").mockResolvedValue([]);
    vi.spyOn(api, "pits").mockResolvedValue([]);
    vi.spyOn(api, "startingGrid").mockResolvedValue([]);
    vi.spyOn(api, "sessionResult").mockResolvedValue([]);
    vi.spyOn(api, "overtakes").mockResolvedValue([]);
    vi.spyOn(api, "teamRadio").mockResolvedValue([]);
    vi.spyOn(api, "weather").mockResolvedValue([]);
  });

  afterEach(() => {
    stopClock();
    client.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function renderReplay(entry = "/?year=2024&meeting=456&session=123") {
    window.history.replaceState(null, "", entry);
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter
          initialEntries={[entry]}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <RaceWeekend />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it.each([
    [true, "", "Track"],
    [false, "", "Timing"],
    [true, "&ttab=timing", "Timing"],
    [true, "&ttab=chart", "Laps"],
    [false, "&ttab=map", "Timing"],
  ])("selects the appropriate tracker tab for compact=%s and URL %s", async (compact, tab, selected) => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(compact);
    useSettings.setState({ replayWelcomeSeen: true });
    const { unmount } = renderReplay(`/?year=2024&meeting=456&session=123${tab}`);
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: selected })
        .some((button) => button.getAttribute("aria-pressed") === "true")).toBe(true);
    });
    if (selected === "Laps") {
      await screen.findAllByText("Lap chart panel");
    }
    unmount();
  });

  it("keeps a phone's explicit Timing choice in the URL", async () => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(true);
    useSettings.setState({ replayWelcomeSeen: true });
    const { unmount } = renderReplay();
    const timing = (await screen.findAllByRole("button", { name: "Timing" }))
      .find((button) => button.hasAttribute("aria-pressed"));
    expect(timing).toBeDefined();
    if (!timing) throw new Error("Mobile Timing tab not found");
    fireEvent.click(timing);
    expect(timing).toHaveAttribute("aria-pressed", "true");
    expect(new URLSearchParams(window.location.search).get("ttab")).toBe("timing");
    unmount();
  });

  it("pins the phone track above the timing tower and keeps the Timing tab usable", async () => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(true);
    useSettings.setState({ replayWelcomeSeen: true });
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&ttab=map");
    const track = await screen.findByTestId("mobile-pinned-track");
    const header = track.parentElement!;
    const timing = screen.getByText("Timing panel");
    expect(header).toHaveClass("sticky", "top-0");
    expect(within(track).getByText("Track preview")).toBeInTheDocument();
    expect(header.compareDocumentPosition(timing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const timingTab = within(header).getByRole("button", { name: "Timing" });
    fireEvent.click(timingTab);
    expect(screen.queryByTestId("mobile-pinned-track")).not.toBeInTheDocument();
    expect(within(header.parentElement!).getByText("Timing panel")).toBeInTheDocument();
    unmount();
  });

  it.each([
    [true, "2d", "Track preview"],
    [true, "3d", "3D track preview"],
    [true, "ring", "ring-lap-counter"],
    [false, "2d", "Track preview"],
    [false, "3d", "3D track preview"],
    [false, "ring", "ring-lap-counter"],
  ] as const)("shows race control above the %s compact %s map", async (compact, mode, mapLabel) => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(compact);
    vi.spyOn(map3dAvailability, "isMap3dAvailable").mockReturnValue(true);
    useSettings.setState({
      replayWelcomeSeen: true,
      mapViewMode: mode,
      timingRaceControlHistoryEnabled: true,
    });
    const row: RaceControl = {
      date: new Date(Date.parse(session.date_start) + 10_000).toISOString(),
      session_key: 123, meeting_key: 456, category: "Other", flag: null,
      scope: null, sector: null, driver_number: null, lap_number: null,
      qualifying_phase: null, message: "TRACK CLEAR",
    };
    client.setQueryData(["raceControl", 123], [row]);
    vi.mocked(api.raceControl).mockResolvedValue([row]);
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&ttab=map");

    const map = mode === "ring"
      ? (await screen.findAllByTestId(mapLabel))[0]
      : (await screen.findAllByText(mapLabel))[0];
    if (compact) {
      expect(screen.queryByTestId("track-map-race-control")).not.toBeInTheDocument();
      expect(screen.getByText("Air")).toBeInTheDocument();
    } else {
      const bar = await screen.findByTestId("track-map-race-control");
      expect(bar.nextElementSibling).toContainElement(map);
      expect(within(bar).getByText("Lap")).toBeInTheDocument();
      expect(screen.queryByText("Air")).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("button", {
      name: "Replay from race control message: TRACK CLEAR",
    })).not.toBeInTheDocument();

    act(() => useTimeline.getState().setT(20_000));
    const bar = await screen.findByTestId("track-map-race-control");
    expect(bar.nextElementSibling).toContainElement(map);
    const ticker = await within(bar).findByRole("button", {
      name: "Replay from race control message: TRACK CLEAR",
    });
    expect(screen.getAllByRole("button", {
      name: "Replay from race control message: TRACK CLEAR",
    })).toHaveLength(1);
    vi.useFakeTimers();
    hoverTimingHistory(ticker.parentElement!);
    vi.useRealTimers();
    expect(within(bar).getByRole("dialog", { name: "Recent race control messages" }))
      .toHaveTextContent("TRACK CLEAR");
    expect(bar).toHaveClass("z-50");
    fireEvent.click(ticker);
    expect(useTimeline.getState().t).toBe(10_000);
    unmount();
  });

  it("keeps the race control ticker beside phone Timing settings", async () => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(true);
    useSettings.setState({ replayWelcomeSeen: true });
    const row: RaceControl = {
      date: session.date_start, session_key: 123, meeting_key: 456,
      category: "Other", flag: null, scope: null, sector: null,
      driver_number: null, lap_number: null, qualifying_phase: null,
      message: "TRACK CLEAR",
    };
    client.setQueryData(["raceControl", 123], [row]);
    vi.mocked(api.raceControl).mockResolvedValue([row]);
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&ttab=timing");
    const ticker = await screen.findByRole("button", {
      name: "Replay from race control message: TRACK CLEAR",
    });
    expect(screen.queryByTestId("track-map-race-control")).not.toBeInTheDocument();
    expect(within(ticker.parentElement!.parentElement!.parentElement!).getByRole(
      "button", { name: /timing.*settings/i },
    )).toBeInTheDocument();
    unmount();
  });

  it.each([true, false])("shows commentary tabs without the session strip on compact=%s", async (compact) => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(compact);
    useSettings.setState({ replayWelcomeSeen: true });
    const row: RaceControl = {
      date: session.date_start, session_key: 123, meeting_key: 456,
      category: "Other", flag: null, scope: null, sector: null,
      driver_number: null, lap_number: null, qualifying_phase: null,
      message: "TRACK CLEAR",
    };
    client.setQueryData(["raceControl", 123], [row]);
    vi.mocked(api.raceControl).mockResolvedValue([row]);
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&view=commentary");
    await screen.findByText("Commentary feed");
    const tabStrip = screen.getByText("Race Control").closest("[data-motion-tab-strip]");
    expect(tabStrip).not.toBeNull();
    expect(tabStrip?.parentElement?.firstElementChild).toBe(tabStrip);
    expect(screen.queryByText("Air")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {
      name: "Replay from race control message: TRACK CLEAR",
    })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Elapsed" })).toBeInTheDocument();
    unmount();
  });

  it("keeps every driver's race-control messages visible when a driver is selected", async () => {
    const actual = await vi.importActual<typeof import("@/components/CommentaryPanels/CommentaryPanels")>(
      "@/components/CommentaryPanels/CommentaryPanels",
    );
    vi.mocked(CommentaryPanels).mockImplementation(actual.CommentaryPanels);
    useSettings.setState({ replayWelcomeSeen: true });
    const drivers: Driver[] = [1, 16].map((driver_number) => ({
      driver_number, broadcast_name: `DRIVER ${driver_number}`,
      full_name: `Driver ${driver_number}`, name_acronym: `D${driver_number}`,
      first_name: "Driver", last_name: String(driver_number),
      team_name: "Test team", team_colour: "3671C6", headshot_url: null,
      country_code: null, session_key: 123, meeting_key: 456,
    }));
    const rows: RaceControl[] = drivers.map(({ driver_number }) => ({
      date: session.date_start, session_key: 123, meeting_key: 456,
      category: "Flag", flag: "BLUE", scope: "Driver", sector: null,
      driver_number, lap_number: 1, qualifying_phase: null,
      message: `WAVED BLUE FLAG FOR CAR ${driver_number}`,
    }));
    client.setQueryData(["drivers", 123], drivers);
    client.setQueryData(["raceControl", 123], rows);
    vi.mocked(api.drivers).mockResolvedValue(drivers);
    vi.mocked(api.raceControl).mockResolvedValue(rows);
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&view=commentary&focus=1");
    expect(await screen.findByText("WAVED BLUE FLAG FOR CAR 1")).toBeInTheDocument();
    expect(await screen.findByText("WAVED BLUE FLAG FOR CAR 16")).toBeInTheDocument();
    expect(screen.queryByText("driver filter active")).not.toBeInTheDocument();
    unmount();
  });

  it("keeps the timed-session countdown and weather strip on the phone map and Timing", async () => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(true);
    useSettings.setState({ replayWelcomeSeen: true });
    const practice: Session = {
      ...session,
      session_name: "Practice 1",
      session_type: "Practice",
      date_end: "2024-01-01T13:00:00Z",
    };
    client.setQueryData(["sessions", 456], [practice]);
    vi.mocked(api.sessions).mockResolvedValue([practice]);
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&ttab=map&t=600");
    await waitFor(() => expect(screen.getByText("P1").parentElement)
      .toHaveTextContent("50:00"));
    expect(screen.getByText("Air")).toBeInTheDocument();

    const timing = screen.getAllByRole("button", { name: "Timing" })
      .find((button) => button.hasAttribute("aria-pressed"));
    if (!timing) throw new Error("Mobile Timing tab not found");
    fireEvent.click(timing);
    expect(screen.queryByTestId("track-map-race-control")).not.toBeInTheDocument();
    expect(screen.getByText("Air")).toBeInTheDocument();
    expect(screen.getByText("P1").parentElement).toHaveTextContent("50:00");
    unmount();
  });

  it("shows detailed weather on the leaderboard", async () => {
    useSettings.setState({ replayWelcomeSeen: true });
    const sample: Weather = {
      air_temperature: 25,
      date: session.date_start,
      humidity: 60,
      meeting_key: 456,
      pressure: 1013,
      rainfall: 0.1,
      session_key: 123,
      track_temperature: 32,
      wind_direction: 90,
      wind_speed: 4.5,
    };
    vi.mocked(api.weather).mockResolvedValue([sample]);

    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&view=leaderboard");
    const strip = await screen.findByText("Humidity");
    const weatherStrip = strip.parentElement?.parentElement;
    expect(weatherStrip).not.toBeNull();
    expect(within(weatherStrip!).getByText("Pressure")).toBeInTheDocument();
    expect(within(weatherStrip!).getByText("1013 hPa")).toBeInTheDocument();
    expect(within(weatherStrip!).getByText("4.5 m/s E")).toBeInTheDocument();
    expect(within(weatherStrip!).getByText("Yes")).toBeInTheDocument();
    expect(screen.queryByText("Track Weather")).not.toBeInTheDocument();
    unmount();
  });

  it("passes the live timed-session countdown to the ring while seeking", async () => {
    useSettings.setState({ replayWelcomeSeen: true, mapViewMode: "ring" });
    const practice: Session = {
      ...session, session_name: "Practice 1", session_type: "Practice",
      date_end: "2024-01-01T13:00:00Z",
    };
    client.setQueryData(["sessions", 456], [practice]);
    vi.mocked(api.sessions).mockResolvedValue([practice]);
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&ttab=map&t=600");
    const ring = (await screen.findAllByTestId("ring-lap-counter"))[0];
    await waitFor(() => expect(ring).toHaveAttribute("data-countdown", "3000000"));
    expect(within(screen.getByTestId("track-map-race-control")).getByText("P1"))
      .toBeInTheDocument();
    act(() => useTimeline.getState().setT(660_000));
    await waitFor(() => expect(screen.getAllByTestId("ring-lap-counter")[0])
      .toHaveAttribute("data-countdown", "2940000"));
    unmount();
  });

  const firstLapStartMs = 300_000;
  it("keeps pit timing available when only the Pit now widget is enabled", async () => {
    useSettings.setState({ replayWelcomeSeen: true, mapShowPitRejoin: false });
    client.setQueryData(["intervals", 123], [{
      date: session.date_start, driver_number: 1, gap_to_leader: 0, interval: 0,
      session_key: 123, meeting_key: 456,
    }]);
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&focus=1&ttab=map");
    const map = (await screen.findAllByText("Track preview"))[0];
    await waitFor(() => expect(map).toHaveAttribute("data-pit-gaps", "1"));
    expect(map).toHaveAttribute("data-pit-projection", "false");
    expect(map).toHaveAttribute("data-pit-widget", "true");
    act(() => useSettings.getState().setSetting("mapShowPitNowWidget", false));
    expect(map).toHaveAttribute("data-pit-gaps", "0");
    unmount();
  });

  it("uses the classified race distance for the ring counter throughout the replay", async () => {
    useSettings.setState({ replayWelcomeSeen: true, mapViewMode: "ring" });
    const start = Date.parse(session.date_start);
    const laps = [
      { lap_number: 1, date_start: new Date(start).toISOString(), driver_number: 1 },
      { lap_number: 10, date_start: new Date(start + 500_000).toISOString(), driver_number: 1 },
      { lap_number: 71, date_start: new Date(start + 6_000_000).toISOString(), driver_number: 1 },
      { lap_number: 72, date_start: new Date(start + 6_100_000).toISOString(), driver_number: 1 },
    ] as Lap[];
    client.setQueryData(lapsQueryKey(123), laps);
    client.setQueryData(["sessionResult", 123], [{ number_of_laps: 71 }]);
    renderReplay("/?year=2024&meeting=456&session=123&view=tracker&t=577");

    await waitFor(() => {
      expect(screen.getAllByTestId("ring-lap-counter")[0]).toHaveTextContent("10/71");
    });
    act(() => useTimeline.getState().setT(6_100_000));
    await waitFor(() => {
      expect(screen.getAllByTestId("ring-lap-counter")[0]).toHaveTextContent("71/71");
    });
  });

  it("uses actual qualifying starts instead of pre-session phase-tagged flags or announcements", async () => {
    client.setQueryData(["sessions", 456], [{ ...session, session_name: "Qualifying", session_type: "Qualifying" }]);
    const row = (ms: number, phase: RaceControl["qualifying_phase"], message: string): RaceControl => ({
      date: new Date(Date.parse(session.date_start) + ms).toISOString(),
      session_key: 123, meeting_key: 456, category: "Other", flag: null,
      scope: null, sector: null, driver_number: null, lap_number: null,
      qualifying_phase: phase, message,
    });
    const rows = [
      row(-737_000, 1, "YELLOW IN TRACK SECTOR 1"),
      row(145, 1, "SESSION STARTED"),
      row(600_000, 1, "SESSION ABORTED"),
      row(900_000, 1, "SESSION STARTED"),
      row(1_100_000, null, "Q2 WILL START AT 16:49"),
      row(1_200_136, 2, "SESSION STARTED"),
      row(2_000_000, null, "START OF Q3 WILL BE DELAYED"),
      row(2_100_131, 3, "SESSION STARTED"),
    ];
    client.setQueryData(["raceControl", 123], rows);
    vi.mocked(api.raceControl).mockResolvedValue(rows);
    renderReplay();
    const q1 = await screen.findByRole("button", { name: "Jump to Q1 start at 00:00" });
    expect(q1).toHaveTextContent("Q1");
    expect(screen.getByRole("button", { name: "Jump to Q2 start at 20:00" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Jump to Q3 start at 35:00" })).toBeInTheDocument();
    fireEvent.click(q1);
    expect(useTimeline.getState().t).toBe(145);
    const showEliminations = await screen.findByRole("button", { name: "Show eliminated drivers" });
    expect(showEliminations).toHaveTextContent("Q1");
    expect(showEliminations).not.toHaveTextContent("Eliminated");
    fireEvent.click(showEliminations);
    expect(await screen.findByRole("button", { name: "Close elimination dialog" })).toBeInTheDocument();
  });

  const gps: Location = {
    date: session.date_start, session_key: 123, meeting_key: 456,
    driver_number: 44, x: 100, y: 200, z: 0,
  };

  function readyForWelcome() {
    useSettings.setState({ tourSeenVersion: 0 });
    const driver: Driver = {
      driver_number: 44, broadcast_name: "L HAMILTON", full_name: "Lewis Hamilton",
      first_name: "Lewis", last_name: "Hamilton", name_acronym: "HAM",
      team_name: "Mercedes", team_colour: "27F4D2", headshot_url: null,
      country_code: null, session_key: 123, meeting_key: 456,
    };
    const lap: Lap = {
      date_start: new Date(Date.parse(session.date_start) + firstLapStartMs).toISOString(),
      driver_number: 44, lap_number: 1, session_key: 123, meeting_key: 456,
      lap_duration: 90, duration_sector_1: 30, duration_sector_2: 30,
      duration_sector_3: 30, is_pit_out_lap: false, i1_speed: null,
      i2_speed: null, st_speed: null, segments_sector_1: null,
      segments_sector_2: null, segments_sector_3: null,
    };
    client.setQueryData(["drivers", 123], [driver]);
    client.setQueryData(["positions", 123], [{
      date: session.date_start, driver_number: 44, position: 1,
      session_key: 123, meeting_key: 456,
    }]);
    client.setQueryData(lapsQueryKey(123), [lap]);
    client.setQueryData(["location-chunk", 123, 0], [gps]);
    vi.mocked(api.locationWindow).mockResolvedValue([gps]);
  }

  it("only sends pit status to the map while the setting is enabled", async () => {
    useSettings.setState({ replayWelcomeSeen: true });
    client.setQueryData(["raceControl", 123], [{
      category: "Other", date: session.date_start, driver_number: null, flag: null,
      lap_number: null, meeting_key: 456, message: "PIT EXIT CLOSED",
      qualifying_phase: null, scope: "Track", sector: null, session_key: 123,
    }]);
    renderReplay("/?year=2024&meeting=456&session=123&view=tracker");
    const maps = await screen.findAllByText("Track preview");
    expect(maps[0]).toHaveAttribute("data-pit-status", "none");
    act(() => useSettings.getState().setSetting("mapShowPitLaneStatus", true));
    await waitFor(() => expect(maps[0]).toHaveAttribute("data-pit-status", "closed"));
    act(() => useSettings.getState().setSetting("mapShowPitLaneStatus", false));
    expect(maps[0]).toHaveAttribute("data-pit-status", "none");
  });

  it("offers a race-start action instead of opening the tour, and waits for destination GPS", async () => {
    readyForWelcome();
    let resolveGps!: (rows: Location[]) => void;
    vi.mocked(api.locationWindow).mockImplementation(() =>
      new Promise<Location[]>((resolve) => { resolveGps = resolve; }));
    const { unmount } = renderReplay();
    const play = await screen.findByRole("button", { name: "Watch the race start" });
    expect(useSettings.getState().isTourOpen).toBe(false);
    expect(useTimeline.getState().playing).toBe(false);
    fireEvent.click(play);
    expect(screen.getByRole("button", { name: "Preparing replay..." })).toBeDisabled();
    expect(useTimeline.getState().playing).toBe(false);
    await act(async () => resolveGps([gps]));
    await waitFor(() => expect(useTimeline.getState().playing).toBe(true));
    const target = Math.max(0, startLightsWindow(firstLapStartMs).startMs);
    expect(useTimeline.getState().t).toBe(target);
    expect(useTimeline.getState().speed).toBe(1);
    expect(client.getQueryData(["location-chunk", 123, locationChunkIndexFor(target)]))
      .toEqual([gps]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    unmount();
  });

  it.each(["empty", "error"])("does not start a broken preview when GPS returns %s", async (failure) => {
    readyForWelcome();
    if (failure === "empty") vi.mocked(api.locationWindow).mockResolvedValue([]);
    else vi.mocked(api.locationWindow).mockRejectedValue(new Error("GPS unavailable"));
    const { unmount } = renderReplay();
    fireEvent.click(await screen.findByRole("button", { name: "Watch the race start" }));
    await waitFor(() => expect(screen.getByRole("dialog"))
      .toHaveTextContent(failure === "empty" ? "Track data is unavailable" : "Could not load the replay"));
    expect(useTimeline.getState().playing).toBe(false);
    expect(screen.getByRole("button", { name: "Watch the race start" })).toBeEnabled();
    vi.mocked(api.locationWindow).mockResolvedValue([gps]);
    fireEvent.click(screen.getByRole("button", { name: "Watch the race start" }));
    await waitFor(() => expect(useTimeline.getState().playing).toBe(true));
    unmount();
  });

  it("keeps dismissal persistent without starting playback or a tour", async () => {
    readyForWelcome();
    const first = renderReplay();
    fireEvent.click(await screen.findByRole("button", { name: "Dismiss replay introduction" }));
    expect(useSettings.getState().replayWelcomeSeen).toBe(true);
    expect(useSettings.getState().isTourOpen).toBe(false);
    expect(useTimeline.getState().playing).toBe(false);
    first.unmount();
    const second = renderReplay();
    await screen.findAllByText("Track preview");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    second.unmount();
  });

  it("uses a labelled modal with trapped focus and Escape dismissal", async () => {
    readyForWelcome();
    const { unmount } = renderReplay();
    const dialog = await screen.findByRole("dialog", { name: "Go straight to lights out" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAccessibleDescription(
      "Follow every car on the track map. Pause, scrub or pick a driver as you watch.",
    );
    expect(dialog).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Dismiss replay introduction" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "Take a tour" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.body.style.overflow).not.toBe("hidden");
    expect(useTimeline.getState().playing).toBe(false);
    unmount();
  });

  it("dismisses the welcome dialog when its backdrop is clicked", async () => {
    readyForWelcome();
    const { unmount } = renderReplay();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(dialog.parentElement!);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useSettings.getState().replayWelcomeSeen).toBe(true);
    unmount();
  });

  it("switches phones from timing to the visible track map when starting the preview", async () => {
    readyForWelcome();
    vi.spyOn(media, "useMediaQuery").mockReturnValue(true);
    const { unmount } = renderReplay();
    fireEvent.click(await screen.findByRole("button", { name: "Watch the race start" }));
    await waitFor(() => expect(useTimeline.getState().playing).toBe(true));
    expect(new URLSearchParams(window.location.search).get("ttab")).toBe("map");
    expect(new URLSearchParams(window.location.search).get("t"))
      .toBe(String(Math.round(startLightsWindow(firstLapStartMs).startMs / 1000)));
    expect(new URLSearchParams(window.location.search).has("speed")).toBe(false);
    expect(screen.getAllByText("Track preview")).not.toHaveLength(0);
    unmount();
  });

  it.each([
    [true, "2d"],
    [true, "ring"],
    [false, "2d"],
    [false, "ring"],
  ] as const)("shows one selected-driver HUD in the map pane for compact=%s and mode=%s", async (compact, mode) => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(compact);
    useSettings.setState({ mapShowDriverHud: true, mapViewMode: mode });
    const driver: Driver = {
      driver_number: 44,
      broadcast_name: "L HAMILTON",
      full_name: "Lewis Hamilton",
      first_name: "Lewis",
      last_name: "Hamilton",
      name_acronym: "HAM",
      team_name: "Mercedes",
      team_colour: "27F4D2",
      headshot_url: null,
      country_code: null,
      session_key: 123,
      meeting_key: 456,
    };
    client.setQueryData(["drivers", 123], [driver]);

    const { unmount } = renderReplay(
      "/?year=2024&meeting=456&session=123&focus=44&ttab=map",
    );

    expect(await screen.findAllByTestId("focused-telemetry")).toHaveLength(1);
    const hud = screen.getByTestId("focused-telemetry");
    expect(hud).toHaveTextContent("HAM");
    expect(hud).toHaveAttribute("data-layout", mode === "ring" ? "ring" : compact ? "panel" : "widget");
    if (!compact || mode === "ring") expect(screen.getByTestId("map-telemetry-overlay")).toContainElement(hud);
    else expect(screen.queryByTestId("map-telemetry-overlay")).not.toBeInTheDocument();
    const mapViews = mode === "ring"
      ? screen.getAllByTestId("ring-lap-counter")
      : screen.getAllByText("Track preview");
    if (compact && mode === "2d") {
      const track = screen.getByTestId("mobile-pinned-track");
      expect(track.compareDocumentPosition(hud) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(hud.compareDocumentPosition(screen.getByText("Timing panel")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    } else {
      expect(mapViews.some((map) => map.parentElement?.parentElement?.contains(hud))).toBe(true);
    }
    expect(screen.queryByText("Map overlay telemetry")).not.toBeInTheDocument();
    act(() => useSettings.getState().setSetting("mapShowDriverHud", false));
    expect(screen.queryByTestId("focused-telemetry")).not.toBeInTheDocument();
    unmount();
  });

  it("does not keep selected-driver telemetry below the phone timing table", async () => {
    vi.spyOn(media, "useMediaQuery").mockReturnValue(true);
    useSettings.setState({ mapShowDriverHud: true });
    const { unmount } = renderReplay(
      "/?year=2024&meeting=456&session=123&focus=44&ttab=timing",
    );
    await screen.findAllByText("Timing panel");
    expect(screen.queryByTestId("focused-telemetry")).not.toBeInTheDocument();
    unmount();
  });

  it("can dismiss a preview while its GPS request is still pending", async () => {
    readyForWelcome();
    let resolveGps!: (rows: Location[]) => void;
    vi.mocked(api.locationWindow).mockImplementation(() =>
      new Promise<Location[]>((resolve) => { resolveGps = resolve; }));
    const { unmount } = renderReplay();
    fireEvent.click(await screen.findByRole("button", { name: "Watch the race start" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss replay introduction" }));
    await act(async () => resolveGps([gps]));
    expect(useTimeline.getState().playing).toBe(false);
    expect(useTimeline.getState().t).toBe(0);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    unmount();
  });

  it("opens the tour only from the secondary action", async () => {
    readyForWelcome();
    const { unmount } = renderReplay();
    fireEvent.click(await screen.findByRole("button", { name: "Take a tour" }));
    expect(useSettings.getState().isTourOpen).toBe(true);
    expect(await screen.findByText("Optional guided tour")).toBeInTheDocument();
    expect(useTimeline.getState().playing).toBe(false);
    unmount();
  });

  it("does not offer an introduction over a live session", async () => {
    readyForWelcome();
    client.setQueryData(["sessions", 456], [{
      ...session,
      date_start: new Date(Date.now() - 60_000).toISOString(),
      date_end: new Date(Date.now() + 60_000).toISOString(),
    }]);
    const { unmount } = renderReplay();
    await screen.findAllByText("Track preview");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useSettings.getState().isTourOpen).toBe(false);
    unmount();
  });

  function prepareLiveSession() {
    const now = Date.now();
    const liveSession = {
      ...session,
      date_start: new Date(now - 120_000).toISOString(),
      date_end: new Date(now + 3_600_000).toISOString(),
    };
    client.setQueryData(["sessions", 456], [liveSession]);
    vi.mocked(api.sessions).mockResolvedValue([liveSession]);
    return liveSession;
  }

  it("starts live playback while history loads, then summarizes only earlier events", async () => {
    const liveSession = prepareLiveSession();
    useSettings.setState({ toastsEnabled: false, catchupSummaryDefaultFilters: ["flag"] });
    let resolveHistory!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { resolveHistory = resolve; })));
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&view=leaderboard");
    await waitFor(() => expect(useTimeline.getState().playing).toBe(true));
    const joinedAt = useTimeline.getState().t;
    expect(joinedAt).toBeGreaterThanOrEqual(120_000);
    expect(useTimeline.getState().speed).toBe(1);
    expect(screen.queryByRole("dialog", { name: "While you were away" })).not.toBeInTheDocument();

    const start = Date.parse(liveSession.date_start);
    const row = (offset: number, message: string) => ({
      session_key: 123, meeting_key: 456, date: new Date(start + offset).toISOString(),
      category: "Flag", flag: "YELLOW", message, driver_number: null,
      lap_number: null, qualifying_phase: null, scope: "Track", sector: null,
    });
    await act(async () => resolveHistory(Response.json({
      events: [
        { sequence: 1, topic: "v1/race_control", payload: row(10_000, "Earlier yellow flag") },
        { sequence: 2, topic: "v1/race_control", payload: row(300_000, "Future yellow flag") },
      ],
      nextCursor: 2, hasMore: false, incomplete: true,
    })));
    const dialog = await screen.findByRole("dialog", { name: "While you were away" });
    expect(within(dialog).getByText("Earlier yellow flag")).toBeInTheDocument();
    expect(within(dialog).queryByText("Future yellow flag")).not.toBeInTheDocument();
    expect(within(dialog).getByText(/history may be incomplete/i)).toBeInTheDocument();

    const frames: ((time: number) => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (callback: (time: number) => void) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    startClock();
    act(() => {
      for (const time of [0, 16, 32, 48]) frames.shift()?.(time);
    });
    expect(useTimeline.getState().t).toBeGreaterThan(joinedAt);
    expect(useTimeline.getState().playing).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("dialog", { name: "While you were away" })).not.toBeInTheDocument();
    unmount();
  });

  it("preserves a timed link in a live session", async () => {
    const liveSession = prepareLiveSession();
    client.setQueryData(["raceControl", 123], [{
      session_key: 123, meeting_key: 456, date: liveSession.date_start,
      category: "Flag", flag: "YELLOW", message: "Earlier yellow flag",
      driver_number: null, lap_number: null, qualifying_phase: null, scope: "Track", sector: null,
    }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&t=90");
    await screen.findAllByText("Track preview");
    expect(useTimeline.getState().t).toBe(90_000);
    expect(useTimeline.getState().playing).toBe(false);
    expect(screen.queryByRole("dialog", { name: "While you were away" })).not.toBeInTheDocument();
    unmount();
  });

  it("starts live without a summary when the catch-up setting is disabled", async () => {
    const liveSession = prepareLiveSession();
    useSettings.setState({ catchupSummaryEnabled: false });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      events: [{
        sequence: 1, topic: "v1/race_control", payload: {
          session_key: 123, date: liveSession.date_start, message: "Yellow flag",
          flag: "YELLOW", driver_number: null, lap_number: null,
        },
      }],
      nextCursor: 1, hasMore: false, incomplete: true,
    })));
    const { unmount } = renderReplay();
    await waitFor(() => expect(screen.getByText(/history may be incomplete/i)).toBeInTheDocument());
    await waitFor(() => expect(api.teamRadio).toHaveBeenCalled());
    expect(useTimeline.getState().playing).toBe(true);
    expect(screen.queryByRole("dialog", { name: "While you were away" })).not.toBeInTheDocument();
    unmount();
  });

  it("uses available events and warns in the summary when shared history fails", async () => {
    const liveSession = prepareLiveSession();
    useSettings.setState({ catchupSummaryDefaultFilters: ["flag"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
    vi.mocked(api.raceControl).mockResolvedValue([{
      session_key: 123, meeting_key: 456, date: liveSession.date_start,
      category: "Flag", flag: "YELLOW", message: "Earlier yellow flag",
      driver_number: null, lap_number: null, qualifying_phase: null, scope: "Track", sector: null,
    }]);
    const { unmount } = renderReplay();
    const dialog = await screen.findByRole("dialog", { name: "While you were away" });
    expect(within(dialog).getByText("Earlier yellow flag")).toBeInTheDocument();
    expect(within(dialog).getByText(/history may be incomplete/i)).toBeInTheDocument();
    expect(useTimeline.getState().playing).toBe(true);
    unmount();
  });

  it("does not show an empty live catch-up summary", async () => {
    prepareLiveSession();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      events: [], nextCursor: 0, hasMore: false, incomplete: false,
    })));
    const { unmount } = renderReplay();
    await waitFor(() => expect(api.teamRadio).toHaveBeenCalled());
    await waitFor(() => expect(useTimeline.getState().playing).toBe(true));
    expect(screen.queryByRole("dialog", { name: "While you were away" })).not.toBeInTheDocument();
    unmount();
  });

  it.each(["before", "after"] as const)("does not auto-start %s the scheduled session", async (when) => {
    const now = Date.now();
    const scheduled = {
      ...session,
      date_start: new Date(now + (when === "before" ? 60_000 : -120_000)).toISOString(),
      date_end: new Date(now + (when === "before" ? 120_000 : -1_000)).toISOString(),
    };
    client.setQueryData(["sessions", 456], [scheduled]);
    vi.mocked(api.sessions).mockResolvedValue([scheduled]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
    const { unmount } = renderReplay();
    await screen.findAllByText("Track preview");
    expect(useTimeline.getState().t).toBe(0);
    expect(useTimeline.getState().playing).toBe(false);
    unmount();
  });

  it("does not start a pending preview after leaving the replay page", async () => {
    readyForWelcome();
    let resolveGps!: (rows: Location[]) => void;
    vi.mocked(api.locationWindow).mockImplementation(() =>
      new Promise<Location[]>((resolve) => { resolveGps = resolve; }));
    const { unmount } = renderReplay();
    fireEvent.click(await screen.findByRole("button", { name: "Watch the race start" }));
    unmount();
    await act(async () => resolveGps([gps]));
    expect(useTimeline.getState().playing).toBe(false);
  });

  it("leaves a shared moment paused without a welcome prompt", async () => {
    readyForWelcome();
    const { unmount } = renderReplay("/?year=2024&meeting=456&session=123&t=10");
    await screen.findAllByText("Track preview");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(useTimeline.getState().t).toBe(10_000);
    expect(useTimeline.getState().playing).toBe(false);
    expect(useSettings.getState().isTourOpen).toBe(false);
    unmount();
  });

  it("offers ordinary playback for a non-race session", async () => {
    readyForWelcome();
    client.setQueryData(["sessions", 456], [{
      ...session, session_type: "Practice", session_name: "Practice 1",
    }]);
    const { unmount } = renderReplay();
    fireEvent.click(await screen.findByRole("button", { name: "Play replay" }));
    await waitFor(() => expect(useTimeline.getState().playing).toBe(true));
    expect(useTimeline.getState().t).toBe(0);
    unmount();
  });

  it("shows panels without an overlay and keeps playback usable while radio waits", async () => {
    let resolveDrivers!: (rows: Driver[]) => void;
    vi.mocked(api.drivers).mockImplementation(() =>
      new Promise<Driver[]>((resolve) => { resolveDrivers = resolve; }));
    vi.mocked(api.teamRadio).mockImplementation(() => new Promise(() => {}));
    const { unmount } = renderReplay();
    expect(await screen.findAllByText("Track preview")).not.toHaveLength(0);
    expect(screen.getByRole("status")).not.toHaveClass("absolute", "inset-0");
    expect(api.teamRadio).not.toHaveBeenCalled();
    await act(async () => resolveDrivers([]));
    await waitFor(() => expect(api.teamRadio).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText("Loading replay")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(useTimeline.getState().playing).toBe(true);
    expect(screen.getAllByText("Track preview")).not.toHaveLength(0);
    unmount();
  });

  it("releases secondary feeds after an essential failure and retries only failed requests", async () => {
    vi.mocked(api.positions).mockRejectedValueOnce(new Error("Timing unavailable"));
    const { unmount } = renderReplay();
    const retry = await screen.findByRole("button", { name: "Retry failed requests" });
    await waitFor(() => expect(api.teamRadio).toHaveBeenCalledTimes(1));
    expect(api.positions).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    await waitFor(() => expect(api.positions).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry failed requests" }))
      .not.toBeInTheDocument());
    expect(api.drivers).toHaveBeenCalledTimes(1);
    expect(api.teamRadio).toHaveBeenCalledTimes(1);
    unmount();
  });

  it.each([401, 403])("shows a terminal access state for %s instead of loading or broken panels", async (status) => {
    vi.mocked(api.drivers).mockRejectedValue(new OpenF1Error(status, "drivers"));
    // Other requests can still be queued when the access failure arrives.
    vi.mocked(api.positions).mockImplementation(() => new Promise(() => {}));
    useTimeline.getState().setPlaying(true);
    const { unmount } = renderReplay();
    expect(await screen.findByRole("heading", {
      name: "Session data requires OpenF1 access",
    })).toBeInTheDocument();
    expect(screen.queryByText("Loading replay")).not.toBeInTheDocument();
    expect(screen.queryByText("Timing panel")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry failed requests" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Browse schedule" }))
      .toHaveAttribute("href", "/schedule?year=2024");
    expect(screen.getByText(/This session's data is currently unavailable/)).toBeInTheDocument();
    const openF1 = screen.getByRole("link", { name: "OpenF1" });
    expect(openF1).toHaveAttribute("href", "https://openf1.org/");
    expect(openF1).toHaveAttribute("target", "_blank");
    expect(openF1).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/Enjoy F1 Replay\? Buy me a coffee/)).toBeInTheDocument();
    const supportButton = screen.getByRole("link", {
      name: "Support on Buy Me a Coffee",
    });
    expect(supportButton).toHaveAttribute("href", "https://buymeacoffee.com/matt_varga");
    expect(supportButton).toHaveAttribute("target", "_blank");
    expect(supportButton).toHaveAttribute("rel", "noopener noreferrer");
    expect(useTimeline.getState().playing).toBe(false);
    fireEvent.keyDown(window, { key: " " });
    expect(useTimeline.getState().playing).toBe(false);
    expect(api.teamRadio).not.toHaveBeenCalled();
    unmount();
  });

  it("loads a selected historical replay despite a denied calendar refresh with cached metadata", async () => {
    readyForWelcome();
    useSettings.setState({ replayWelcomeSeen: true });
    client.getQueryCache().find({ queryKey: ["sessions", 456] })!.setState({
      error: new OpenF1Error(401, "sessions"),
      status: "error",
    });
    const { unmount } = renderReplay();
    expect(await screen.findAllByText("Track preview")).not.toHaveLength(0);
    expect(screen.queryByRole("heading", {
      name: "Session data requires OpenF1 access",
    })).not.toBeInTheDocument();
    await waitFor(() => expect(api.teamRadio).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(useTimeline.getState().playing).toBe(true);
    unmount();
  });
});
