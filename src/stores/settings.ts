import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CornerSpeedClass } from "@/utils/corners";
import { DRIVER_HISTORY_EVENT_FILTERS, SPEEDS, type DriverHistoryEventKind } from "@/constants";

export type MapViewMode = "2d" | "3d" | "ring";

// All user-configurable preferences. These are persisted to localStorage.
export interface AppSettings {
  scheduleViewMode: "cards" | "map" | "calendar";
  scheduleTimeMode: "local" | "track";
  scheduleSessionsOpen: boolean;
  // Notifications
  toastsEnabled: boolean;
  toastRadio: boolean;
  toastRadioAutoplay: boolean;
  toastSoundsEnabled: boolean;
  toastFlag: boolean;
  toastInvestigation: boolean;
  toastPenalty: boolean;
  toastOvertake: boolean;
  toastPit: boolean;
  toastFastestLap: boolean;
  toastUndercut: boolean;
  notificationMaxVisible: 2 | 4 | 6 | 8;
  // Track Map
  mapShowCompoundBadges: boolean;
  mapShowBattleRings: boolean;
  mapShowDriverHud: boolean;
  mapShowSectorFlags: boolean;
  mapShowSectorBox: boolean;
  /** 2D map: show the S1 / S2 timing-gate markers. */
  mapShowSectorMarkers: boolean;
  mapShowTrackControls: boolean;
  mapShowCompass: boolean;
  mapShowWeather: boolean;
  /** 2D and ring: decorative rain at the playhead, independent of weather readings. */
  mapWeatherEffectsEnabled: boolean;
  mapShowClock: boolean;
  mapShowDriverAcronym: boolean;
  mapShowDriverNumberInside: boolean;
  mapShowRaceLeader: boolean;
  /** Brief FIA stewards race-control banner on the track map (logo + message). */
  mapShowFiaStewards: boolean;
  mapStartLightsSound: boolean;
  mapShowMarshalHeatmap: boolean;
  mapShowCornerNumbers: boolean;
  mapShowKerbs: boolean;
  mapShowElevation: boolean;
  mapShowPitRejoin: boolean;
  /** Show the focused driver's Pit now / Rejoin summary independently of map projections. */
  mapShowPitNowWidget: boolean;
  /** Show the last reported pit-lane and entry/exit status on map geometry. */
  mapShowPitLaneStatus: boolean;
  /** 2D / 3D map: the camera follows the focused car (toggled from the map toolbar). */
  mapFollowFocusedCar: boolean;
  /** 2D / 3D map: colour the track with the focused driver's lap (speed, delta, braking, legend). */
  mapShowDriverHeatmap: boolean;
  /** Track map view: SVG map, Mapbox 3D map (when available), or the lap-progress ring. */
  mapViewMode: MapViewMode;
  /** Ring view: space the circle by lap time (reference lap) instead of distance. */
  mapRingTimeScale: boolean;
  /** Ring view: label gaps to the car ahead, the leader, or the focused car ("focus"; falls back to "interval" without one). */
  mapRingGapMode: "interval" | "leader" | "focus";
  /** Ring view: run the lap anticlockwise. */
  mapRingReverse: boolean;
  /** Ring view: show the focused driver's projected pit-window outcomes. */
  mapRingShowPitWindowOutcomes: boolean;
  /** 3D map lighting follows the sun at the circuit at the playhead (else the app theme). */
  mapView3dSessionLighting: boolean;
  /** 3D map: drape everything over Mapbox terrain (elevation). */
  mapView3dTerrain: boolean;
  /** 3D map: paint flags (marshal posts + flagged sectors) onto the track. */
  mapView3dFlagColors: boolean;
  /** 3D map: per-sector condition ribbon (green when clear, flag colour when flagged). */
  mapView3dSectorRibbon: boolean;
  /** 3D map: rain from the session's weather data. */
  mapView3dWeatherEffects: boolean;
  /** 3D map: Standard style 3D buildings, trees and landmarks. */
  mapView3dBuildings: boolean;
  /** 3D map: barriers, catch fences, pit wall and start gantry beside the track. */
  mapView3dTrackside: boolean;
  /** 3D map: striped entry, apex and exit kerbs. */
  mapView3dKerbs: boolean;
  /** 3D map: corner run-off surfaces and painted bands. */
  mapView3dRunoff: boolean;
  /** 3D map: 3D car models when zoomed in (off = 2D-style markers at every zoom). */
  mapView3dCarModels: boolean;
  /** 3D map: colour the focused car's trail by speed (else its team colour). */
  mapView3dSpeedTrail: boolean;
  /** 3D map: ribbon + interval between cars battling within 1 s (races). */
  mapView3dBattleGaps: boolean;
  // Leaderboard
  leaderboardTelemetry: boolean;
  timingShowMinisectors: boolean;
  timingHoverDialogsEnabled: boolean;
  timingRaceControlHistoryEnabled: boolean;
  timingPitHistoryEnabled: boolean;
  timingDriverHistoryEnabled: boolean;
  timingGapHistoryEnabled: boolean;
  timingPositionHistoryEnabled: boolean;
  timingLapHistoryEnabled: boolean;
  timingSectorHistoryEnabled: boolean;
  /** Lap, sector, gap and interval hover dialogs draw their trend charts. */
  timingHistoryChartsVisible: boolean;
  timingDriverHistoryDefaultFilters: DriverHistoryEventKind[];
  // Driver Tracker
  trackerTimingTelemetry: boolean;
  trackerTimingCompactColumn: boolean;
  trackerTimingMobileCarData: boolean;
  trackerTimingShowPosition: boolean;
  trackerTimingShowDriver: boolean;
  trackerTimingShowAlerts: boolean;
  trackerTimingShowBestLap: boolean;
  trackerTimingShowLastLap: boolean;
  trackerTimingShowGap: boolean;
  trackerTimingShowInterval: boolean;
  trackerTimingShowS1: boolean;
  trackerTimingShowS2: boolean;
  trackerTimingShowS3: boolean;
  trackerTimingShowPosDelta: boolean;
  trackerTimingShowTyre: boolean;
  trackerTimingShowPit: boolean;
  trackerTimingShowLap: boolean;
  trackerTimingShowSpeed: boolean;
  trackerTimingShowGear: boolean;
  trackerTimingShowRpm: boolean;
  trackerTimingShowThrBrk: boolean;
  trackerTimingShowDrs: boolean;
  timingMobileShowPosition: boolean;
  timingMobileShowDriver: boolean;
  timingMobileShowAlerts: boolean;
  timingMobileShowBestLap: boolean;
  timingMobileShowLastLap: boolean;
  timingMobileShowGap: boolean;
  timingMobileShowS1: boolean;
  timingMobileShowS2: boolean;
  timingMobileShowS3: boolean;
  timingMobileShowPosDelta: boolean;
  timingMobileShowTyre: boolean;
  timingMobileShowPitCount: boolean;
  timingMobileShowInterval: boolean;
  timingMobileShowLap: boolean;
  trackScreenshotPngEnabled: boolean;
  // Telemetry charts: corner speed bands per class
  telemetryCornerZonesLow: boolean;
  telemetryCornerZonesMedium: boolean;
  telemetryCornerZonesHigh: boolean;
  // Support
  showCoffeeWidget: boolean;
  // Playback
  defaultSpeed: number;
  showPlaybackSpeedControls: boolean;
  showPlaybackEventChips: boolean;
  catchupSummaryEnabled: boolean;
  catchupSummaryDefaultFilters: string[];
  showCsvExportButtons: boolean;
  showNextRaceWeekendBanner: boolean;
  // Appearance
  lightMode: boolean;
  // Privacy
  amplitudeSessionReplayEnabled: boolean;
  // Units
  metricSystem: "metric" | "imperial";
  // Onboarding
  /** Last `TOUR_VERSION` the user finished or skipped (0 = never). Kept on reset. */
  tourSeenVersion: number;
  /** First-use replay prompt has been offered. Kept on reset. */
  replayWelcomeSeen: boolean;
}

/** Setting that controls whether each corner speed class is shaded on telemetry charts. */
export const TELEMETRY_CORNER_ZONE_SETTINGS = {
  low: "telemetryCornerZonesLow",
  medium: "telemetryCornerZonesMedium",
  high: "telemetryCornerZonesHigh",
} as const satisfies Record<CornerSpeedClass, keyof AppSettings>;

/** Category tabs in the settings panel; used to deep-link from a view. */
export const SETTINGS_TAB_IDS = [
  "general",
  "playback",
  "notifications",
  "timing",
  "telemetry",
  "track",
  "interface",
] as const;
export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];

export function isSettingsTabId(value: unknown): value is SettingsTabId {
  return (SETTINGS_TAB_IDS as readonly unknown[]).includes(value);
}

interface SettingsStore extends AppSettings {
  isOpen: boolean;
  /** Tab the modal opens on. */
  modalTab: SettingsTabId;
  openModal: (tab?: SettingsTabId) => void;
  closeModal: () => void;
  isHelpOpen: boolean;
  openHelp: () => void;
  closeHelp: () => void;
  isTourOpen: boolean;
  openTour: () => void;
  closeTour: () => void;
  setSetting: <K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K],
  ) => void;
  reset: () => void;
}

export const SETTINGS_DEFAULTS: AppSettings = {
  scheduleViewMode: "cards",
  scheduleTimeMode: "local",
  scheduleSessionsOpen: true,
  toastsEnabled: true,
  toastRadio: true,
  toastRadioAutoplay: false,
  toastSoundsEnabled: false,
  toastFlag: true,
  toastInvestigation: true,
  toastPenalty: true,
  toastOvertake: true,
  toastPit: true,
  toastFastestLap: true,
  toastUndercut: true,
  notificationMaxVisible: 4,
  mapShowCompoundBadges: true,
  mapShowBattleRings: false,
  mapShowDriverHud: true,
  mapShowSectorFlags: true,
  mapShowSectorBox: false,
  mapShowSectorMarkers: true,
  mapShowTrackControls: false,
  mapShowCompass: true,
  mapShowWeather: true,
  mapWeatherEffectsEnabled: true,
  mapShowClock: false,
  mapShowDriverAcronym: true,
  mapShowDriverNumberInside: false,
  mapShowRaceLeader: true,
  mapShowFiaStewards: true,
  mapStartLightsSound: true,
  mapShowMarshalHeatmap: false,
  mapShowCornerNumbers: true,
  mapShowKerbs: false,
  mapShowElevation: false,
  mapShowPitRejoin: true,
  mapShowPitNowWidget: true,
  mapShowPitLaneStatus: false,
  mapFollowFocusedCar: false,
  mapShowDriverHeatmap: false,
  mapViewMode: "2d",
  mapRingTimeScale: true,
  mapRingGapMode: "interval",
  mapRingReverse: false,
  mapRingShowPitWindowOutcomes: false,
  mapView3dSessionLighting: true,
  mapView3dTerrain: false,
  mapView3dFlagColors: true,
  mapView3dSectorRibbon: true,
  mapView3dWeatherEffects: true,
  mapView3dBuildings: true,
  mapView3dTrackside: true,
  mapView3dKerbs: true,
  mapView3dRunoff: false,
  mapView3dCarModels: true,
  mapView3dSpeedTrail: true,
  mapView3dBattleGaps: false,
  leaderboardTelemetry: true,
  timingShowMinisectors: true,
  timingHoverDialogsEnabled: true,
  timingRaceControlHistoryEnabled: true,
  timingPitHistoryEnabled: true,
  timingDriverHistoryEnabled: true,
  timingGapHistoryEnabled: true,
  timingPositionHistoryEnabled: true,
  timingLapHistoryEnabled: true,
  timingSectorHistoryEnabled: true,
  timingHistoryChartsVisible: true,
  timingDriverHistoryDefaultFilters: ["race_control", "pit", "lap", "radio"],
  trackerTimingTelemetry: true,
  trackerTimingCompactColumn: true,
  trackerTimingMobileCarData: false,
  trackerTimingShowPosition: true,
  trackerTimingShowDriver: true,
  trackerTimingShowAlerts: true,
  trackerTimingShowBestLap: true,
  trackerTimingShowLastLap: false,
  trackerTimingShowGap: true,
  trackerTimingShowInterval: false,
  trackerTimingShowS1: true,
  trackerTimingShowS2: true,
  trackerTimingShowS3: true,
  trackerTimingShowPosDelta: true,
  trackerTimingShowTyre: true,
  trackerTimingShowPit: true,
  trackerTimingShowLap: false,
  trackerTimingShowSpeed: true,
  trackerTimingShowGear: false,
  trackerTimingShowRpm: false,
  trackerTimingShowThrBrk: true,
  trackerTimingShowDrs: true,
  timingMobileShowPosition: true,
  timingMobileShowDriver: true,
  timingMobileShowAlerts: false,
  timingMobileShowBestLap: true,
  timingMobileShowLastLap: false,
  timingMobileShowGap: true,
  timingMobileShowS1: false,
  timingMobileShowS2: false,
  timingMobileShowS3: false,
  timingMobileShowPosDelta: true,
  timingMobileShowTyre: true,
  timingMobileShowPitCount: true,
  timingMobileShowInterval: false,
  timingMobileShowLap: false,
  trackScreenshotPngEnabled: false,
  telemetryCornerZonesLow: true,
  telemetryCornerZonesMedium: true,
  telemetryCornerZonesHigh: true,
  showCoffeeWidget: true,
  defaultSpeed: 4,
  showPlaybackSpeedControls: true,
  showPlaybackEventChips: false,
  catchupSummaryEnabled: true,
  catchupSummaryDefaultFilters: [
    "penalty",
    "fastest_lap",
    "investigation",
    "radio",
  ],
  showCsvExportButtons: true,
  showNextRaceWeekendBanner: false,
  lightMode: false,
  amplitudeSessionReplayEnabled: true,
  metricSystem: "metric",
  tourSeenVersion: 0,
  replayWelcomeSeen: false,
};

/**
 * v0 → v1: the `mapView3d` boolean became `mapViewMode` (adds the ring view).
 * v1 → v2: remove Enhanced track visuals; track details are always visible.
 * v2 → v3: split the Pit now widget from the pit projection setting.
 * Other unknown fields are kept; missing ones are filled from the defaults.
 */
export function migrateSettings(persisted: unknown, version: number): AppSettings {
  const state = { ...(persisted as Record<string, unknown> | null) };
  if (version < 3 && state.mapShowPitNowWidget === undefined) {
    state.mapShowPitNowWidget = state.mapShowPitRejoin ?? SETTINGS_DEFAULTS.mapShowPitNowWidget;
  }
  if (version < 1) {
    if (state.mapViewMode === undefined) {
      state.mapViewMode = state.mapView3d === true ? "3d" : "2d";
    }
    delete state.mapView3d;
  }
  if (version < 2) delete state.mapShowEnhancedVisuals;
  return state as unknown as AppSettings;
}

const SETTINGS_FILE_FORMAT = "f1-replay-settings";
const SETTINGS_FILE_VERSION = 1;
const LOCAL_ONLY_SETTINGS = new Set(["tourSeenVersion", "replayWelcomeSeen"]);
const SETTING_CHOICES: Record<string, readonly unknown[]> = {
  scheduleViewMode: ["cards", "map", "calendar"],
  scheduleTimeMode: ["local", "track"],
  mapViewMode: ["2d", "3d", "ring"],
  mapRingGapMode: ["interval", "leader", "focus"],
  metricSystem: ["metric", "imperial"],
  defaultSpeed: SPEEDS,
  notificationMaxVisible: [2, 4, 6, 8],
};
const CATCHUP_FILTERS = ["pit", "flag", "penalty", "overtake", "fastest_lap", "undercut", "investigation", "radio"];

export function exportSettings(settings: AppSettings): string {
  const preferences = Object.fromEntries(
    Object.keys(SETTINGS_DEFAULTS)
      .filter((key) => !LOCAL_ONLY_SETTINGS.has(key))
      .map((key) => [key, settings[key as keyof AppSettings]]),
  );
  return JSON.stringify({ format: SETTINGS_FILE_FORMAT, version: SETTINGS_FILE_VERSION, settings: preferences }, null, 2);
}

/** Validates the entire file before returning a preference-only patch. */
export function parseSettingsImport(text: string): Partial<AppSettings> {
  const file: unknown = JSON.parse(text);
  if (!file || typeof file !== "object" || Array.isArray(file)) throw new Error("Choose an F1 Replay settings export.");
  const envelope = file as Record<string, unknown>;
  if (envelope.format !== SETTINGS_FILE_FORMAT || envelope.version !== SETTINGS_FILE_VERSION) {
    throw new Error("This file is not a supported F1 Replay settings export.");
  }
  const data = envelope.settings;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("The file has no settings object.");
  const entries = Object.entries(data);
  if (entries.length === 0) throw new Error("The file contains no preferences.");
  for (const [key, value] of entries) {
    if (!Object.hasOwn(SETTINGS_DEFAULTS, key) || LOCAL_ONLY_SETTINGS.has(key)) {
      throw new Error(`Unsupported setting: ${key}.`);
    }
    const fallback = SETTINGS_DEFAULTS[key as keyof AppSettings];
    const choices = SETTING_CHOICES[key];
    const arrayChoices: readonly string[] = key === "timingDriverHistoryDefaultFilters"
      ? DRIVER_HISTORY_EVENT_FILTERS.map((filter) => filter.kind)
      : CATCHUP_FILTERS;
    const valid = choices
      ? choices.includes(value)
      : Array.isArray(fallback)
        ? Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === "string" && arrayChoices.includes(item))
        : typeof value === typeof fallback;
    if (!valid) throw new Error(`Invalid value for ${key}.`);
  }
  // All keys and values above have been validated against the AppSettings schema.
  return Object.fromEntries(entries) as Partial<AppSettings>;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...SETTINGS_DEFAULTS,
      isOpen: false,
      modalTab: "general",
      openModal: (tab = "general") => set({ isOpen: true, modalTab: tab }),
      closeModal: () => set({ isOpen: false }),
      isHelpOpen: false,
      openHelp: () => set({ isHelpOpen: true }),
      closeHelp: () => set({ isHelpOpen: false }),
      isTourOpen: false,
      openTour: () => set({ isTourOpen: true }),
      closeTour: () => set({ isTourOpen: false }),
      setSetting: (key, value) => set((s) => ({ ...s, [key]: value })),
      // Resetting preferences shouldn't repeat onboarding.
      reset: () =>
        set((s) => ({
          ...s,
          ...SETTINGS_DEFAULTS,
          tourSeenVersion: s.tourSeenVersion,
          replayWelcomeSeen: s.replayWelcomeSeen,
        })),
    }),
    {
      name: "f1-replay-settings",
      version: 3,
      migrate: migrateSettings,
      // Only persist the AppSettings fields, not the modal state or actions.
      partialize: (state) => {
        const {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          isOpen,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          modalTab,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          openModal,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          closeModal,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          isHelpOpen,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          openHelp,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          closeHelp,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          isTourOpen,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          openTour,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          closeTour,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          setSetting,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          reset,
          ...settings
        } = state;
        return settings as AppSettings;
      },
    },
  ),
);
