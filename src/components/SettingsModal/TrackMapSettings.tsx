import { lazy, Suspense, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { Stint, Weather } from "@/api/types";
import { TrackMap } from "@/components/TrackMap/TrackMap";
import { isMap3dAvailable } from "@/components/TrackMap3D/availability";
import { hasCircuitGeometry } from "@/data/circuitGeometry";
import { useLocationChunks } from "@/hooks/useLocationChunks";
import { useDrivers, useLatestMeeting, useLaps, useSessions } from "@/hooks/useSession";
import { trackEvent } from "@/lib/analytics";
import type { AppSettings, MapViewMode } from "@/stores/settings";
import type { BattleGap } from "@/timeline/director";
import type { TrackFlagState } from "@/timeline/raceControl";
import { SectionHeader, SettingRow } from "@/components/UI";

// Only fetched when the 3D preview is shown.
const TrackMap3D = lazy(() =>
  import("@/components/TrackMap3D/TrackMap3D").then((m) => ({ default: m.TrackMap3D })),
);

// Ring preview is lazy too, so the settings chunk doesn't carry it.
const TrackRing = lazy(() =>
  import("@/components/TrackRing/TrackRing").then((m) => ({ default: m.TrackRing })),
);

type Toggle = (key: keyof AppSettings) => (value: boolean) => void;
type MapView = MapViewMode;

/** Latest race weekend's data plus a few staged extras, so every setting is visible. */
function usePreviewData(loadHeatmapLap: boolean) {
  const latestMeeting = useLatestMeeting();
  const meeting = latestMeeting.data;
  const sessions = useSessions(meeting?.meeting_key ?? null);
  const session = useMemo(() => {
    const rows = sessions.data ?? [];
    return (
      rows.find((row) => row.session_type === "Race") ??
      [...rows].sort((a, b) => Date.parse(b.date_start) - Date.parse(a.date_start))[0] ??
      null
    );
  }, [sessions.data]);
  const sessionStartMs = session ? Date.parse(session.date_start) : 0;
  const drivers = useDrivers(session?.session_key ?? null);
  const previewDrivers = useMemo(() => drivers.data?.slice(0, 3) ?? [], [drivers.data]);
  const previewFocusDriver = previewDrivers[0] ?? null;
  const laps = useLaps(
    loadHeatmapLap ? session?.session_key ?? null : null,
    previewFocusDriver?.driver_number,
  );
  const completedPreviewLaps = laps.data?.filter(
    (lap) => lap.date_start != null && lap.lap_duration != null,
  );
  const previewLap =
    completedPreviewLaps?.[completedPreviewLaps.length - 1]?.lap_number ?? null;
  const location = useLocationChunks(
    session?.session_key ?? null,
    Number.isFinite(sessionStartMs) ? sessionStartMs : null,
    0,
    0,
    { includeNextChunk: false, prefetchChunks: false },
  );
  const previewTimeMs = useMemo(() => {
    let latestOnTrackTime = Number.NEGATIVE_INFINITY;
    for (const point of location.data) {
      if (point.x === 0 && point.y === 0) continue;
      const time = Date.parse(point.date) - sessionStartMs;
      if (Number.isFinite(time)) latestOnTrackTime = Math.max(latestOnTrackTime, time);
    }
    return Number.isFinite(latestOnTrackTime) ? latestOnTrackTime : null;
  }, [location.data, sessionStartMs]);
  const activeCompounds = useMemo(
    () =>
      new Map(
        previewDrivers.map((driver, index) => [
          driver.driver_number,
          {
            compound: (["SOFT", "MEDIUM", "HARD"][index] ?? "UNKNOWN") as Stint["compound"],
            age: 12 + index * 5,
          },
        ]),
      ),
    [previewDrivers],
  );
  const battlingDrivers = useMemo(
    () => new Set(previewDrivers.slice(0, 2).map((driver) => driver.driver_number)),
    [previewDrivers],
  );
  const pitRejoinGaps = useMemo(
    () => new Map(previewDrivers.map((driver, index) => [driver.driver_number, index * 5])),
    [previewDrivers],
  );
  const battleGaps = useMemo<BattleGap[]>(
    () =>
      previewDrivers.length > 1
        ? [
            {
              chaser: previewDrivers[1]!.driver_number,
              ahead: previewDrivers[0]!.driver_number,
              gap: 0.8,
            },
          ]
        : [],
    [previewDrivers],
  );
  const weather: Weather | null = session
    ? {
        air_temperature: 22,
        date: session.date_start,
        humidity: 58,
        meeting_key: session.meeting_key,
        pressure: 1015,
        rainfall: 0,
        session_key: session.session_key,
        track_temperature: 31,
        wind_direction: 225,
        wind_speed: 2.8,
      }
    : null;
  // A yellow at the first marshal post, so flag settings have something to show.
  const trackFlagState: TrackFlagState = {
    globalFlag: null,
    marshalFlags: { 1: "YELLOW" },
    maxMarshalSector: 3,
    updatedAtMs: sessionStartMs,
  };
  return {
    meeting,
    session,
    sessionStartMs,
    drivers: drivers.data ?? [],
    locationData: location.data,
    previewTimeMs,
    previewDrivers,
    previewFocusDriver,
    previewLap,
    activeCompounds,
    battlingDrivers,
    pitRejoinGaps,
    battleGaps,
    weather,
    trackFlagState,
    unavailable: latestMeeting.isError || sessions.isError,
  };
}

function ViewSwitch({
  view,
  available3d,
  onChange,
}: {
  view: MapView;
  available3d: boolean;
  onChange: (view: MapView) => void;
}) {
  const option = (value: MapView, label: string, disabled = false) => (
    <button
      type="button"
      role="radio"
      aria-checked={view === value}
      disabled={disabled}
      onClick={() => onChange(value)}
      title={disabled ? "3D needs a Mapbox token and WebGL2" : undefined}
      className={`h-7 px-3 text-caption font-black uppercase tracking-widest transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-f1red ${
        view === value ? "bg-f1red text-white" : "text-muted hover:bg-panel hover:text-fg"
      } ${disabled ? "cursor-not-allowed opacity-40" : ""}`}
    >
      {label}
    </button>
  );
  return (
    <div role="radiogroup" aria-label="Map view" className="flex border border-panel">
      {option("2d", "2D map")}
      {option("3d", "3D map", !available3d)}
      {option("ring", "Ring")}
    </div>
  );
}

function TrackMapPreview({
  view,
  settings,
  onExit3d,
}: {
  view: MapView;
  settings: AppSettings;
  onExit3d: () => void;
}) {
  const data = usePreviewData(view !== "ring" && settings.mapShowDriverHeatmap);
  const { session } = data;
  const common = session
    ? {
        sessionKey: session.session_key,
        drivers: data.drivers,
        locationData: data.locationData,
        sessionStartMs: data.sessionStartMs,
        sessionGmtOffset: session.gmt_offset,
        circuitKey: session.circuit_key,
        year: session.year,
        previewTimeMs: data.previewTimeMs ?? undefined,
        focusDriver: data.previewFocusDriver?.driver_number ?? null,
        focusDriverLap: data.previewLap,
        pulseDrivers: data.previewDrivers.slice(0, 1).map((d) => d.driver_number),
        activeCompounds: settings.mapShowCompoundBadges ? data.activeCompounds : undefined,
        battlingDrivers: settings.mapShowBattleRings ? data.battlingDrivers : undefined,
        pitRejoinGaps:
          (settings.mapShowPitRejoin || settings.mapShowPitNowWidget ||
            (view === "ring" && settings.mapRingShowPitWindowOutcomes))
            ? data.pitRejoinGaps
            : undefined,
        showPitProjection: settings.mapShowPitRejoin,
        showPitNowWidget: settings.mapShowPitNowWidget,
        leaderNumber: data.previewFocusDriver?.driver_number ?? null,
        battleGaps: data.battleGaps,
        pitLaneStatus: settings.mapShowPitLaneStatus
          ? { lane: "unknown", entry: "unknown", exit: "closed" } as const
          : null,
        weatherOverlay: settings.mapShowWeather ? data.weather : null,
        weather: data.weather,
        showTrackControls: settings.mapShowTrackControls,
        showFocusedHud: settings.mapShowDriverHud,
        showTrackScreenshot: settings.trackScreenshotPngEnabled,
        showStartReplayHint: false,
        raceLeader: settings.mapShowRaceLeader ? (data.previewDrivers[0] ?? null) : null,
      }
    : null;
  const flagState = settings.mapShowSectorFlags ? data.trackFlagState : null;
  const supports3d = session ? hasCircuitGeometry(session.circuit_key, session.year) : true;

  let body: ReactNode;
  if (!common || !session) {
    body = (
      <div className="flex h-full items-center justify-center text-caption text-muted">
        Loading latest track…
      </div>
    );
  } else if (view === "ring") {
    body = (
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-caption text-muted">
            Loading ring view…
          </div>
        }
      >
        <TrackRing
          {...common}
          circuitShortName={session.circuit_short_name}
          trackFlagState={flagState}
          showSectorBox={settings.mapShowSectorBox}
        />
      </Suspense>
    );
  } else if (view === "3d" && supports3d) {
    body = (
      <Suspense
        fallback={
          <div className="flex h-full items-center justify-center text-caption text-muted">
            Loading 3D map…
          </div>
        }
      >
        <TrackMap3D {...common} trackFlagState={flagState} onExit3d={onExit3d} />
      </Suspense>
    );
  } else {
    body = (
      <TrackMap
        {...common}
        circuitShortName={session.circuit_short_name}
        trackFlagState={flagState}
        showSectorBox={settings.mapShowSectorBox}
        showCompass={settings.mapShowCompass}
      />
    );
  }

  return (
    <div className="overflow-hidden border-t border-panel bg-track">
      <div className="flex items-center justify-between gap-3 border-b border-panel px-3 py-2">
        <div className="min-w-0">
          <div className="text-caption font-black uppercase tracking-eyebrow text-fg">
            Live preview{view === "3d" ? " · 3D" : view === "ring" ? " · Ring" : ""}
          </div>
          <div className="mt-0.5 truncate font-mono text-tiny uppercase tracking-caps text-muted">
            {data.meeting ? `${data.meeting.meeting_name} track map` : "Loading latest race weekend"}
            {settings.mapShowPitLaneStatus ? " · example pit exit closed" : ""}
            {view === "3d" && session && !supports3d ? " · no 3D for this circuit, showing 2D" : ""}
          </div>
        </div>
        {data.unavailable && (
          <span className="shrink-0 font-mono text-tiny uppercase tracking-caps text-muted">
            Preview unavailable
          </span>
        )}
      </div>
      <div className="relative h-[28dvh] min-h-40 max-h-64 w-full">{body}</div>
    </div>
  );
}

/**
 * Track map settings: pick the 2D or 3D map (the live preview follows), then
 * only the settings that apply to that map, grouped by topic.
 */
export function TrackMapSettings({
  settings,
  toggle,
  setViewMode,
}: {
  settings: AppSettings;
  toggle: Toggle;
  setViewMode: (mode: MapViewMode) => void;
}) {
  const available3d = isMap3dAvailable();
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewId = useId();
  const view: MapView =
    settings.mapViewMode === "3d" && !available3d ? "2d" : settings.mapViewMode;
  const is3d = view === "3d";
  const isRing = view === "ring";
  const is2d = view === "2d";
  const setView = (next: MapView) => {
    if (next === view) return;
    trackEvent("trackmap_view_mode_changed", { mode: next, source: "settings" });
    setViewMode(next);
  };

  const row = (
    key: keyof AppSettings,
    label: string,
    description: string,
    extra: { disabled?: boolean } = {},
  ) => (
    <SettingRow
      label={label}
      description={description}
      checked={Boolean(settings[key])}
      onChange={toggle(key)}
      disabled={extra.disabled}
    />
  );

  return (
    <>
      <div className="shrink-0">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SectionHeader>Track Map</SectionHeader>
          <ViewSwitch view={view} available3d={available3d} onChange={setView} />
        </div>
        {!available3d && (
          <div className="pt-2 text-caption text-muted">
            3D map isn't available here: it needs a Mapbox token and a browser with WebGL2.
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
        <div className="mt-3 border border-panel">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-caption font-black uppercase tracking-eyebrow text-fg hover:bg-panel focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-f1red"
            aria-label={previewOpen ? "Live preview Hide" : "Live preview Show"}
            aria-expanded={previewOpen}
            aria-controls={previewId}
            onClick={() => setPreviewOpen((open) => !open)}
          >
            <span>Live preview</span>
            <span className="flex items-center gap-1 text-muted">
              {previewOpen ? "Hide" : "Show"}
              {previewOpen ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            </span>
          </button>
          <div id={previewId} hidden={!previewOpen}>
            {previewOpen && <TrackMapPreview view={view} settings={settings} onExit3d={() => setView("2d")} />}
          </div>
        </div>
        <SectionHeader>Track</SectionHeader>
        {isRing && (
          <>
            {row(
              "mapRingTimeScale",
              "Space by lap time",
              "A full turn is a reference lap: gaps read as angles and slow corners take more of the circle. Off: spaced by distance",
            )}
            {row("mapRingReverse", "Anticlockwise", "Run the lap anticlockwise round the dial")}
          </>
        )}
        {row(
          "mapShowPitLaneStatus",
          "Pit exit light",
          "Show the last reported pit lane, entry and exit status on the map; missing updates can make it outdated",
        )}
        {row(
          "mapShowCornerNumbers",
          "Corner numbers",
          isRing ? "Corner numbers inside the ring (ticks are always shown)" : "Corner numbers next to the track",
        )}
        {is2d && row("mapShowKerbs", "Track kerbs", "Show red-and-white kerb markings at corner entry, apex, and exit")}
        {is3d && row("mapView3dKerbs", "Track kerbs", "Show red-and-white kerb markings at corner entry, apex, and exit")}
        {is3d && row("mapView3dRunoff", "Run-off areas", "Show corner run-off surfaces and painted bands")}
        {!isRing && row("mapShowElevation", "Elevation heatmap", "Colour the track by altitude (blue = low, yellow = high)")}
        {is3d && row("mapView3dBuildings", "3D buildings and trees", "Buildings, trees and landmarks around the circuit")}
        {is3d &&
          row(
            "mapView3dTrackside",
            "Trackside barriers",
            "Tyre walls, barriers and catch fences, the pit wall and the start-light gantry",
          )}
        {is3d &&
          row(
            "mapView3dTerrain",
            "Terrain",
            "Hills and elevation (e.g. Spa, COTA). Street-level detail looks softer with it on",
          )}

        <SectionHeader>Flags & Sectors</SectionHeader>
        {is2d && row("mapShowSectorMarkers", "Sector markers", "Show the S1/S2 timing gates on the 2D track")}
        {row("mapShowSectorFlags", "Sector flags", "Tint the track where yellow, red and safety car flags are out")}
        {is3d &&
          row(
            "mapView3dFlagColors",
            "Flag colours on track",
            settings.mapShowSectorFlags
              ? "Paint flags onto the 3D track surface: flagged marshal posts and timing sectors"
              : "Turn on Sector flags to use this",
            { disabled: !settings.mapShowSectorFlags },
          )}
        {is3d &&
          row(
            "mapView3dSectorRibbon",
            "Sector condition ribbon",
            "Band along each timing sector: green when clear, the flag colour when flagged",
          )}
        {is2d &&
          row(
            "mapShowMarshalHeatmap",
            "Marshal sector heatmap",
            "Paint every marshal post's stretch as a coloured segment (S1 red / S2 yellow / S3 blue)",
          )}

        <SectionHeader>Cars</SectionHeader>
        {row("mapShowDriverAcronym", "Driver acronym labels", "Show 3-letter driver labels next to cars")}
        {row("mapShowDriverNumberInside", "Driver number inside dot", "Show the driver number centred in each car marker")}
        {row("mapShowCompoundBadges", "Tyre compound badges", "Compound colour on each car marker")}
        {row("mapShowBattleRings", "DRS / Overtake Mode gap rings", "Highlight drivers within 1 s of the car ahead. The current gap does not confirm eligibility at a detection point")}
        {is3d &&
          row(
            "mapView3dCarModels",
            "3D car models",
            "Swap car markers for 3D cars when zoomed in. Off: keep the markers at every zoom",
          )}
        {is3d &&
          row(
            "mapView3dSpeedTrail",
            "Speed-coloured trail",
            "Colour the focused car's trail by speed (blue slow → red fast). Off: team colour",
          )}
        {is3d &&
          row(
            "mapView3dBattleGaps",
            "Battle gap ribbons",
            "Mark the track between cars within 1 s and show the gap (races). Focused car: its battles only",
          )}
        {!isRing &&
          row(
            "mapShowDriverHeatmap",
            "Driver heatmap",
            "Colour the track with the focused driver's last lap: speed, time gained or lost against their previous lap, and braking points. Also in map quick settings",
          )}
        {row(
          "mapShowPitRejoin",
          "Pit rejoin projection",
          "Where the focused driver would rejoin if they pitted now, with the pit window on the track and the rivals in it highlighted (races)",
        )}

        {is3d && (
          <>
            <SectionHeader>Weather & lighting</SectionHeader>
            {row(
              "mapView3dSessionLighting",
              "Session time-of-day lighting",
              "Light the map like the circuit's local time at that moment (night races look like night). Off: follow the app's light/dark theme",
            )}
            {row("mapView3dWeatherEffects", "Weather effects", "Rain on the map when it rained at the circuit at that moment")}
          </>
        )}

        {!is3d && (
          <>
            <SectionHeader>Weather</SectionHeader>
            {row(
              "mapWeatherEffectsEnabled",
              "Weather effects",
              "Subtle rain and atmosphere in 2D and ring when rain is reported at the playhead. Also in map quick settings; independent of the weather panel",
            )}
          </>
        )}
        <SectionHeader>Overlays</SectionHeader>
        {row(
          "mapShowDriverHud",
          "Focused driver HUD",
          "Selected-driver speed, gear, RPM, throttle and brake in a map widget. On phones it appears below the map",
        )}
        {row("mapShowRaceLeader", "Race leader badge", "Show the P1 race leader badge with headshot")}
        {row(
          "mapShowFiaStewards",
          "FIA stewards badge",
          "Brief banner with the FIA mark when stewards race-control messages arrive",
        )}
        {row("mapShowWeather", "Weather readings", "Weather panel on the map")}
        {!is3d && row("mapShowSectorBox", "Sector status box", "S1/S2/S3 flag chips next to the compass")}
        {row(
          "mapShowPitNowWidget",
          "Pit now widget",
          "Show the focused driver's predicted rejoin position and pit time loss in a separate summary widget (desktop, races). Independent of the on-track projection",
        )}
        {isRing && row(
          "mapRingShowPitWindowOutcomes",
          "Pit window outcomes",
          "Name the drivers who would pass or fall behind if the focused driver pitted now (races)",
        )}
        {is2d && row("mapShowCompass", "Compass overlay", "North indicator next to the track controls")}
        {row("mapShowClock", "Track time clock", "The circuit's local time and yours")}
        <SectionHeader>Controls</SectionHeader>
        {!isRing && row(
          "mapFollowFocusedCar",
          "Follow focused car",
          "Keep the map camera centred on the focused driver",
        )}
        {!isRing &&
          row(
            "mapShowTrackControls",
            "Track controls",
            is3d ? "Recenter and camera mode buttons" : "Rotate, zoom and fit-track buttons",
          )}
        {row("trackScreenshotPngEnabled", "PNG track snapshot", "Button to download the map as an image")}

        <SectionHeader>Sound</SectionHeader>
        {row("mapStartLightsSound", "Start light sounds", "Beep as each race start light comes on")}
      </div>
    </>
  );
}
