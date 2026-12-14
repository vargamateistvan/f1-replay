import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import type {
  Driver,
  Position,
  Interval,
  Pit,
  Lap,
  RaceControl,
  StartingGrid,
  Stint,
  CarData,
  Overtake,
  TeamRadio,
} from "@/api/types";
import { teamColor } from "@/utils/color";
import { laneDuration } from "@/utils/pit";
import { formatTimeSeconds } from "@/utils/time";
import {
  PIT_LANE_FALLBACK_MS,
  TELEMETRY_SPEED_ALERT_KMH,
  TELEMETRY_SPEED_BAR_MAX_KMH,
  type TimingHistoryCellPad,
} from "@/constants";
import { deriveFinishedDrivers } from "@/utils/finish";
import {
  deletedLapKeys,
  lapKey,
  parseLapDeletions,
} from "@/utils/lapDeletions";
import { deriveRetiredDrivers } from "@/utils/retirement";
import { useSettings } from "@/stores/settings";
import { animateMotion, motionEnabled, tabSwapMotion } from "@/lib/motion";
import {
  toDisplaySpeed,
  speedUnitLabel,
  speedUnitCompactLabel,
} from "@/utils/units";
import {
  detectQualiPhase,
  isQualiSession,
  isTimedSession,
  type QualiPhase,
} from "@/utils/session";
import { normalizeRaceControl } from "@/timeline/raceControl";
import {
  buildDriverTimeIndex,
  countPerDriverAt,
  latestPerDriverAt,
} from "@/utils/driverTimeIndex";
import { lastAtOrBefore, upperBoundByValue } from "@/utils/sortedTime";
import { SectorBar, type SectorTier } from "./SectorBar";
import { TyreBadge } from "./TyreBadge";
import { DriverPitHistory } from "./DriverPitHistory";
import { DriverEventHistory } from "./DriverEventHistory";
import { DriverGapHistory } from "./DriverGapHistory";
import { DriverPositionHistory } from "./DriverPositionHistory";
import { DriverLapHistory } from "./DriverLapHistory";
import { DriverSectorHistory } from "./DriverSectorHistory";
import { extractInvolvedDriverNumbers } from "@/utils/driverEvents";
import { DriverHeadshot } from "@/components/DriverHeadshot";
import { TOKEN_HEX } from "@/designTokens";
import { usePinnedMobileHeader } from "@/hooks/usePinnedMobileHeader";
import {
  TRACKER_HEADER_CELL,
  TRACKER_HEADER_CELL_COMPACT,
  TRACKER_HEADER_ROW,
  TRACKER_ROW,
  trackerRowBackground,
} from "@/components/RaceChart/trackerTable";
import type { PitBattle } from "@/utils/undercut";
import {
  TelemetryDrsBadge,
  TelemetryGear,
  TelemetryPedals,
  TelemetryShiftLights,
} from "@/components/TelemetryReadouts/TelemetryReadouts";
import { RadioPlayingIndicator } from "@/components/RadioAudio/RadioPlayback";
import { useRadioPlayback } from "@/stores/radioPlayback";

interface Props {
  readonly drivers: Driver[];
  readonly positions: Position[];
  readonly intervals: Interval[];
  readonly pits: Pit[];
  readonly pitBattles?: PitBattle[];
  readonly overtakes?: Overtake[];
  readonly radios?: TeamRadio[];
  readonly laps: Lap[];
  readonly raceControl?: RaceControl[];
  readonly stints?: Stint[];
  readonly grid?: StartingGrid[];
  readonly sessionTimeMs: number;
  readonly sessionStartMs: number;
  readonly sessionName?: string;
  readonly totalLapCount?: number | null;
  /** Latest car-data sample per driver at the playhead. When provided, the tower
   *  renders live telemetry columns (speed/gear/rpm/throttle/brake/DRS). */
  readonly carData?: ReadonlyMap<number, CarData>;
  readonly showMinisectors?: boolean;
  readonly compactDriverColumn?: boolean;
  /** Render RPM/gear/throttle/brake/DRS as one combined column instead of
   *  separate speed/gear/RPM/throttle-brake/DRS columns. */
  readonly combinedTelemetryColumn?: boolean;
  readonly wideSectors?: boolean;
  readonly dense?: boolean;
  readonly showDenseMobileTelemetry?: boolean;
  readonly showIntervalColumn?: boolean;
  readonly showFullLastName?: boolean;
  readonly showMobilePositionColumn?: boolean;
  readonly showMobileDriverColumn?: boolean;
  readonly showMobileAlertsColumn?: boolean;
  readonly showMobileBestLapColumn?: boolean;
  readonly showMobileLastLapColumn?: boolean;
  readonly showMobileGapColumn?: boolean;
  readonly showMobileS1Column?: boolean;
  readonly showMobileS2Column?: boolean;
  readonly showMobileS3Column?: boolean;
  readonly showMobilePosDeltaColumn?: boolean;
  readonly showMobileTyreColumn?: boolean;
  readonly showMobilePitCountColumn?: boolean;
  readonly showMobileIntervalColumn?: boolean;
  readonly showMobileCurrentLapColumn?: boolean;
  readonly showMobileSectorsColumns?: boolean;
  readonly columnVisibility?: Partial<TimingColumnVisibility>;
  readonly isLoading?: boolean;
  readonly selectedDriver?: number | null;
  readonly compareDriver?: number | null;
  readonly onSelectDriver?: (driverNumber: number) => void;
  readonly fullWidthTable?: boolean;
  readonly mobileStickyTopRef?: RefObject<HTMLElement>;
  /** Race finish time (in ms relative to session start) — used to mark post-race outlaps. */
  readonly chequeredMs?: number | null;
}

function responsiveColumnClass(mobile: boolean, desktop: boolean): string {
  if (mobile) return desktop ? "" : "md:hidden";
  return desktop ? "hidden md:table-cell" : "hidden";
}

interface SessionBestOwner {
  driverNumber: number;
  lapNumber: number;
  time: number;
}

interface TimingColumnVisibility {
  position: boolean;
  driver: boolean;
  alerts: boolean;
  bestLap: boolean;
  lastLap: boolean;
  gap: boolean;
  interval: boolean;
  s1: boolean;
  s2: boolean;
  s3: boolean;
  posDelta: boolean;
  tyre: boolean;
  pit: boolean;
  currentLap: boolean;
  speed: boolean;
  gear: boolean;
  rpm: boolean;
  thrBrk: boolean;
  drs: boolean;
}

interface SortedRow {
  driverNumber: number;
  displayPosition: number;
  eliminatedPhase: QualiPhase | null;
}

type TimingDisplayValue = number | string | null;
type TimingHighlightField = "bestLap" | "lastLap" | "gap" | "interval";

const Q3_GRID_SIZE = 10;
const LAP_SET_FLASH_MS = 4_000;
const TIMING_CELL_FLASH_MS = 1_400;
/** How long a gap/interval stays green or red after it changes. */
const TIMING_CELL_TONE_MS = 5_000;
/** A playhead move bigger than this (or any backwards move) is a seek, not
 *  playback, so value changes across it must not flash or colour cells. */
const TIMING_SEEK_JUMP_MS = 5_000;

function fmtGap(val: TimingDisplayValue) {
  if (val === null) return "—";
  if (typeof val === "string") return val;
  if (val === 0) return "LEAD";
  return `+${val.toFixed(3)}`;
}

function fmtInterval(val: TimingDisplayValue) {
  if (val === null) return "—";
  if (typeof val === "string") return val;
  if (Math.abs(val) < 0.0005) return "—";
  return `+${val.toFixed(3)}`;
}

function fmtTime(sec: number | null): string {
  return formatTimeSeconds(sec) ?? "—";
}

function sectorTier(
  t: number | null,
  best: number | null,
  personalBest: number | null,
): SectorTier {
  if (t === null) return "none";
  if (best !== null && t <= best) return "fastest";
  if (personalBest !== null && t <= personalBest) return "personal";
  return "normal";
}

function lapTimeTier(
  lapTime: number | null,
  sessionBest: number | null,
  personalBest: number | null,
): SectorTier {
  if (lapTime === null) return "none";
  if (sessionBest !== null && lapTime <= sessionBest) return "fastest";
  if (personalBest !== null && lapTime <= personalBest) return "personal";
  return "normal";
}

function StatusBadgeTooltip({
  label,
  tooltip,
  badgeClassName,
  tooltipAccentClassName,
  ariaLabel,
}: Readonly<{
  label: string;
  tooltip: string;
  badgeClassName: string;
  tooltipAccentClassName?: string;
  ariaLabel: string;
}>) {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;

      const tooltipWidth = 224;
      const viewportPad = 8;
      const left = Math.min(
        Math.max(viewportPad, rect.left),
        window.innerWidth - tooltipWidth - viewportPad,
      );

      setPosition({
        top: rect.bottom + 8,
        left,
      });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);

    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  return (
    <span className="relative inline-flex shrink-0">
      <span
        ref={anchorRef}
        className={badgeClassName}
        aria-label={ariaLabel}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(!open)}
      >
        {label}
      </span>
      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <span
            role="tooltip"
            className="pointer-events-none fixed z-tooltip w-56 max-w-[calc(100vw-2rem)] overflow-hidden rounded-sm border border-panel bg-surface text-left shadow-2xl"
            style={{ top: position.top, left: position.left }}
          >
            <span className="flex h-6 items-center bg-f1red px-2 text-tiny font-black uppercase tracking-caps text-white">
              {ariaLabel}
            </span>
            <span className="relative block px-3 py-2">
              <span
                aria-hidden="true"
                className={`absolute inset-y-0 left-0 w-0.5 ${tooltipAccentClassName ?? "bg-f1red"}`}
              />
              <span className="block whitespace-normal break-words text-caption font-semibold normal-case leading-3 tracking-normal text-fg/90">
                {tooltip}
              </span>
            </span>
          </span>,
          document.body,
        )}
    </span>
  );
}

const LAP_TIME_COLOUR: Record<string, string> = {
  fastest: "text-purple",
  personal: "text-green-fg",
  normal: "text-yellow-fg",
  none: "text-muted",
};

const TH = TRACKER_HEADER_CELL;
const TH_COMPACT = TRACKER_HEADER_CELL_COMPACT;

const THROTTLE_COLOR = TOKEN_HEX.green;
const BRAKE_COLOR = TOKEN_HEX.red;

function clampPct(value: number) {
  return Math.max(0, Math.min(100, value));
}

function PedalTrace({ throttle, brake }: { throttle: number; brake: number }) {
  const t = Math.round(clampPct(throttle));
  const b = Math.round(clampPct(brake));
  return (
    <span
      role="img"
      aria-label={`Throttle ${t}%, brake ${b}%`}
      title={`Throttle ${t}% · Brake ${b}%`}
      className="flex items-end gap-0.5 h-4 shrink-0"
    >
      <span className="flex h-full w-1.5 items-end overflow-hidden bg-panel">
        <span
          className="w-full transition-[height] duration-150 motion-reduce:transition-none"
          style={{ height: `${b}%`, background: BRAKE_COLOR }}
        />
      </span>
      <span className="flex h-full w-1.5 items-end overflow-hidden bg-panel">
        <span
          className="w-full transition-[height] duration-150 motion-reduce:transition-none"
          style={{ height: `${t}%`, background: THROTTLE_COLOR }}
        />
      </span>
    </span>
  );
}

function isSpeedAlert(speedKmh: number): boolean {
  return speedKmh > TELEMETRY_SPEED_ALERT_KMH;
}

function MeterBar({
  pct,
  alert,
}: {
  pct: number;
  alert: boolean;
}) {
  return (
    <span className="block h-[3px] overflow-hidden bg-panel">
      <span
        className={`block h-full transition-[width] duration-150 ease-out motion-reduce:transition-none ${alert ? "bg-red" : "bg-fg"}`}
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
      />
    </span>
  );
}

/** Fixed-width parts (speed 2.5rem · gear 1rem · rpm shift lights · pedals · DRS
 *  1.75rem) so the column width only depends on whether DRS is shown. */
function CombinedTelemetry({
  car,
  speed,
  speedUnit,
  showDrs,
}: {
  car: CarData;
  speed: string;
  speedUnit: string;
  showDrs: boolean;
}) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap font-mono tabular-nums leading-none">
      <span className="flex w-10 shrink-0 items-baseline justify-end gap-0.5">
        <span
          className={`text-compact font-bold ${isSpeedAlert(car.speed) ? "text-red" : "text-fg"}`}
        >
          {speed}
        </span>
        <span className="text-micro font-semibold tracking-wider text-muted">
          {speedUnit}
        </span>
      </span>
      <TelemetryGear gear={car.n_gear} size="compact" />
      <TelemetryShiftLights rpm={car.rpm} compact showLabel={false} />
      <PedalTrace throttle={car.throttle} brake={car.brake} />
      {showDrs && (
        <span className="flex w-7 shrink-0 justify-center">
          <TelemetryDrsBadge drs={car.drs} compact />
        </span>
      )}
    </span>
  );
}

function MobilePedalMeter({
  label,
  value,
  color,
  labelClassName,
}: {
  label: string;
  value: number | null;
  color: string;
  labelClassName: string;
}) {
  const clamped = value === null ? 0 : clampPct(value);
  const activeSegments = Math.round(clamped / 20);

  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className={`shrink-0 ${labelClassName}`}>{label}</span>
      {/* Segments shrink with the cell so narrow mobile columns never overflow */}
      <span className="flex min-w-0 max-w-[2.25rem] flex-1 items-center gap-px">
        {Array.from({ length: 5 }, (_, i) => {
          const active = i < activeSegments;
          return (
            <span
              key={i}
              className="h-1.5 min-w-0 flex-1"
              style={{
                background: active
                  ? color
                  : value === null
                    ? "rgb(var(--color-panel) / 1)"
                    : "rgb(var(--color-track) / 1)",
                opacity: active ? 1 : 0.65,
              }}
            />
          );
        })}
      </span>
    </span>
  );
}

// Same #111/#fff checker used by the TrackMap finish line and RaceControl rows.
const CHEQUERED_BADGE_STYLE: CSSProperties = {
  backgroundColor: "#fff",
  backgroundImage:
    "conic-gradient(#111 25%, transparent 0 50%, #111 0 75%, transparent 0)",
  backgroundSize: "4px 4px",
};

function isRaceSession(sessionName?: string) {
  if (!sessionName) return false;
  const n = sessionName.toLowerCase();
  return n.includes("race") || n.includes("sprint");
}

function displayLastName(driver: Driver | undefined, driverNumber: number) {
  if (!driver) return String(driverNumber);
  if (driver.last_name) return driver.last_name;
  const parts = driver.full_name?.trim().split(/\s+/).filter(Boolean) ?? [];
  return parts.at(-1) ?? driver.name_acronym ?? String(driverNumber);
}

function classifyPenaltyStatus(
  description: string,
  kind: "penalty" | "investigation",
): "noted" | "investigating" | "penalty" | "cleared" {
  const lower = description.toLowerCase();
  if (/no further investigation|no action taken|not investigated/i.test(lower))
    return "cleared";
  if (
    /penalty served|served penalty|has served/i.test(lower) &&
    !/to be served/i.test(lower)
  ) {
    return "cleared";
  }
  if (
    /penalty|drive.through|stop.go|time penalty|grid drop|disqualif|reprimand|lap time deleted/i.test(
      lower,
    )
  ) {
    return "penalty";
  }
  if (/under investigation/i.test(lower)) return "investigating";
  if (/noted|alleged/i.test(lower)) return "noted";
  return kind === "penalty" ? "penalty" : "noted";
}

interface PenaltyMarkerState {
  status: "noted" | "investigating" | "penalty" | "cleared";
  detail: string;
}

type TimingCellTrend = "green" | "red";

export function LiveTiming({
  drivers,
  positions,
  intervals,
  pits,
  pitBattles,
  overtakes = [],
  radios = [],
  laps,
  raceControl = [],
  stints,
  grid,
  sessionName,
  carData,
  showMinisectors = true,
  compactDriverColumn = false,
  combinedTelemetryColumn = false,
  wideSectors = false,
  dense = false,
  showDenseMobileTelemetry = false,
  showIntervalColumn = false,
  showFullLastName = false,
  showMobilePositionColumn = true,
  showMobileDriverColumn = true,
  showMobileAlertsColumn = true,
  showMobileBestLapColumn = true,
  showMobileLastLapColumn = false,
  showMobileGapColumn = true,
  showMobileS1Column = false,
  showMobileS2Column = false,
  showMobileS3Column = false,
  showMobilePosDeltaColumn = true,
  showMobileTyreColumn = true,
  showMobilePitCountColumn = true,
  showMobileIntervalColumn = false,
  showMobileCurrentLapColumn = false,
  showMobileSectorsColumns = false,
  columnVisibility,
  sessionTimeMs,
  sessionStartMs,
  isLoading,
  totalLapCount = null,
  selectedDriver,
  onSelectDriver,
  fullWidthTable = false,
  mobileStickyTopRef,
  chequeredMs = null,
}: Props) {
  const metricSystem = useSettings((s) => s.metricSystem);
  const [timingCellHighlights, setTimingCellHighlights] = useState<
    Record<string, number>
  >({});
  const [timingCellTones, setTimingCellTones] = useState<
    Record<string, TimingCellTrend>
  >({});
  const timingCellTimersRef = useRef<Map<string, number>>(new Map());
  const timingCellSnapshotRef = useRef<Record<
    string,
    string | number | null
  > | null>(null);
  const seekPendingRef = useRef(false);
  const lastPlayheadRef = useRef({ t: sessionTimeMs, start: sessionStartMs });
  const tableRef = useRef<HTMLTableElement | null>(null);
  const headerRowRef = useRef<HTMLTableRowElement | null>(null);
  const prevSelectedDriverRef = useRef(selectedDriver);
  const speedUnitShort = speedUnitLabel(metricSystem);
  const speedUnitCompact = speedUnitCompactLabel(metricSystem);
  const columns: TimingColumnVisibility = {
    position: true,
    driver: true,
    alerts: true,
    bestLap: true,
    lastLap: true,
    gap: true,
    interval: true,
    s1: true,
    s2: true,
    s3: true,
    posDelta: true,
    tyre: true,
    pit: true,
    currentLap: true,
    speed: true,
    gear: true,
    rpm: true,
    thrBrk: true,
    drs: true,
    ...columnVisibility,
  };
  const showTelemetry = carData !== undefined;
  const showDrs = useMemo(() => {
    if (carData === undefined) return false;
    for (const c of carData.values()) {
      if (c.drs !== null) return true;
    }
    return false;
  }, [carData]);
  const currentT = sessionStartMs + sessionTimeMs;

  const driverByNumber = useMemo(
    () => new Map(drivers.map((d) => [d.driver_number, d])),
    [drivers],
  );

  const radioPlaybackById = useRadioPlayback((s) => s.byId);
  const playingRadioDrivers = useMemo(
    () => new Set(Object.values(radioPlaybackById).map((s) => s.driverNumber)),
    [radioPlaybackById],
  );

  // Timestamps are parsed once per data change; per-tick lookups below are
  // binary searches against these indexes.
  const positionIndex = useMemo(
    () => buildDriverTimeIndex(positions, (p) => new Date(p.date).getTime()),
    [positions],
  );

  const posMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const [driverNumber, p] of latestPerDriverAt(positionIndex, currentT))
      m.set(driverNumber, p.position);
    return m;
  }, [positionIndex, currentT]);

  const gridMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const g of grid ?? []) m.set(g.driver_number, g.position);
    return m;
  }, [grid]);

  const startPosMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const [driverNumber, series] of positionIndex) {
      const first = series.items[0];
      if (first) m.set(driverNumber, first.position);
    }
    return m;
  }, [positionIndex]);

  const intervalIndex = useMemo(
    () => buildDriverTimeIndex(intervals, (i) => new Date(i.date).getTime()),
    [intervals],
  );

  const intMap = useMemo(
    () => latestPerDriverAt(intervalIndex, currentT),
    [intervalIndex, currentT],
  );

  // Race control sorted by session-relative time, parsed once.
  const timedRaceControl = useMemo(
    () =>
      raceControl
        .map((entry) => ({
          entry,
          relMs: new Date(entry.date).getTime() - sessionStartMs,
          message: (entry.message ?? "").toUpperCase(),
        }))
        .sort((a, b) => a.relMs - b.relMs),
    [raceControl, sessionStartMs],
  );

  const sessionStartMarkers = useMemo(
    () =>
      timedRaceControl
        .filter(
          ({ message }) =>
            /(STANDING START|SESSION STARTED|RACE START|WILL START|STARTED)/.test(
              message,
            ) && !/END OF/.test(message),
        )
        .map(({ relMs }) => relMs),
    [timedRaceControl],
  );

  const latestSessionStartMs = useMemo(
    () =>
      lastAtOrBefore(sessionStartMarkers, sessionTimeMs, (ms) => ms) ?? null,
    [sessionStartMarkers, sessionTimeMs],
  );

  const timedPits = useMemo(
    () =>
      pits.map((p) => {
        // OpenF1 stamps pit records at pit-lane exit, not entry.
        const exitMs = new Date(p.date).getTime();
        const lane = laneDuration(p);
        return {
          driverNumber: p.driver_number,
          exitMs,
          entryMs: exitMs - (lane ? lane * 1000 : PIT_LANE_FALLBACK_MS),
        };
      }),
    [pits],
  );

  const pittingNow = useMemo(() => {
    const s = new Set<number>();
    for (const { driverNumber, exitMs, entryMs: entry } of timedPits) {
      if (entry <= currentT && currentT <= exitMs) {
        if (
          latestSessionStartMs !== null &&
          entry < sessionStartMs + latestSessionStartMs &&
          currentT >= sessionStartMs + latestSessionStartMs
        ) {
          continue;
        }
        s.add(driverNumber);
      }
    }
    return s;
  }, [timedPits, currentT, latestSessionStartMs, sessionStartMs]);

  // Penalty/investigation events with their targets resolved once; the
  // per-tick pass only replays the ones already shown.
  const penaltyEvents = useMemo(() => {
    if (!sessionStartMs || raceControl.length === 0) return [];
    return normalizeRaceControl(raceControl, sessionStartMs).flatMap(
      (event) => {
        if (event.kind !== "penalty" && event.kind !== "investigation")
          return [];
        const state: PenaltyMarkerState = {
          status: classifyPenaltyStatus(event.description, event.kind),
          detail: event.description,
        };
        const targets =
          event.driverNumber !== null
            ? [event.driverNumber]
            : extractInvolvedDriverNumbers(event.description);
        return [{ ms: event.ms, state, targets }];
      },
    );
  }, [raceControl, sessionStartMs]);

  const penaltyStatusByDriver = useMemo(() => {
    const byDriver = new Map<number, PenaltyMarkerState>();
    for (const event of penaltyEvents) {
      if (event.ms > sessionTimeMs) continue;
      for (const driverNumber of event.targets) {
        byDriver.set(driverNumber, event.state);
      }
    }
    return byDriver;
  }, [penaltyEvents, sessionTimeMs]);

  const pitIndex = useMemo(
    () => buildDriverTimeIndex(pits, (p) => new Date(p.date).getTime()),
    [pits],
  );

  const pitCountMap = useMemo(
    () => countPerDriverAt(pitIndex, currentT),
    [pitIndex, currentT],
  );

  const referenceOrderMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const [driverNumber, position] of [...posMap.entries()].sort(
      (a, b) => a[1] - b[1],
    )) {
      m.set(driverNumber, position);
    }
    for (const [driverNumber, position] of [...startPosMap.entries()].sort(
      (a, b) => a[1] - b[1],
    )) {
      if (!m.has(driverNumber)) m.set(driverNumber, position);
    }
    for (const [driverNumber, position] of [...gridMap.entries()].sort(
      (a, b) => a[1] - b[1],
    )) {
      if (!m.has(driverNumber)) m.set(driverNumber, position);
    }
    const fallbackBase = m.size + 1;
    for (const d of drivers) {
      if (!m.has(d.driver_number)) {
        m.set(d.driver_number, fallbackBase + d.driver_number / 1000);
      }
    }
    return m;
  }, [posMap, startPosMap, gridMap, drivers]);

  const qualiPhase = useMemo(() => {
    if (!isQualiSession(sessionName ?? "")) return null;
    return detectQualiPhase(raceControl, sessionStartMs, sessionTimeMs);
  }, [raceControl, sessionName, sessionStartMs, sessionTimeMs]);

  // First occurrence of each qualifying boundary across the whole session.
  // "First occurrence at or before t" is then just that value when <= t.
  const qualiPhaseMarkers = useMemo(() => {
    let q2StartMs: number | null = null;
    let q3StartMs: number | null = null;
    let q1EndMs: number | null = null;
    let q2EndMs: number | null = null;

    for (const { entry, relMs, message: msg } of timedRaceControl) {
      if (q2StartMs === null && entry.qualifying_phase === 2) q2StartMs = relMs;
      if (q3StartMs === null && entry.qualifying_phase === 3) q3StartMs = relMs;

      if (
        q2StartMs === null &&
        /\bQ2\b/.test(msg) &&
        /(STARTED|START|GREEN|WILL START|SESSION START)/.test(msg)
      ) {
        q2StartMs = relMs;
      }
      if (
        q3StartMs === null &&
        /\bQ3\b/.test(msg) &&
        /(STARTED|START|GREEN|WILL START|SESSION START)/.test(msg)
      ) {
        q3StartMs = relMs;
      }

      if (
        q1EndMs === null &&
        /\bQ1\b/.test(msg) &&
        /(END|ENDED|ELIMINAT|CHEQUERED|OVER|WILL NOT BE RESUMED)/.test(msg)
      ) {
        q1EndMs = relMs;
      }
      if (
        q2EndMs === null &&
        /\bQ2\b/.test(msg) &&
        /(END|ENDED|ELIMINAT|CHEQUERED|OVER|WILL NOT BE RESUMED)/.test(msg)
      ) {
        q2EndMs = relMs;
      }
    }

    return { q2StartMs, q3StartMs, q1EndMs, q2EndMs };
  }, [timedRaceControl]);

  const qualiPhaseStarts = useMemo(() => {
    const visible = (ms: number | null) =>
      ms !== null && ms <= sessionTimeMs ? ms : null;
    return {
      q2StartMs: visible(qualiPhaseMarkers.q2StartMs),
      q3StartMs: visible(qualiPhaseMarkers.q3StartMs),
      q1EndMs: visible(qualiPhaseMarkers.q1EndMs),
      q2EndMs: visible(qualiPhaseMarkers.q2EndMs),
    };
  }, [qualiPhaseMarkers, sessionTimeMs]);

  // Practice/qualifying: laps begun after the final chequered flag are
  // cool-down laps — untimed — while the lap in progress at the flag counts.
  const untimedFromAbs =
    isTimedSession(sessionName ?? "") && chequeredMs !== null
      ? sessionStartMs + chequeredMs
      : Number.POSITIVE_INFINITY;

  // Laps with a start and duration, timestamps parsed once, sorted by end time.
  const timedLaps = useMemo(
    () =>
      laps
        .filter(
          (lap): lap is Lap & { date_start: string; lap_duration: number } =>
            !!lap.date_start && lap.lap_duration !== null,
        )
        .map((lap) => {
          const startMs = new Date(lap.date_start).getTime();
          return { ...lap, startMs, endMs: startMs + lap.lap_duration * 1000 };
        })
        .filter((lap) => lap.startMs < untimedFromAbs)
        .sort((a, b) => a.endMs - b.endMs),
    [laps, untimedFromAbs],
  );

  // Lap times deleted by race control (track limits…) as of the playhead:
  // still shown as the last lap, never as a best lap.
  const lapDeletions = useMemo(
    () => parseLapDeletions(raceControl),
    [raceControl],
  );
  const shownDeletionCount = upperBoundByValue(
    lapDeletions,
    currentT,
    (event) => event.ms,
  );
  const deletedLaps = useMemo(
    () => deletedLapKeys(lapDeletions.slice(0, shownDeletionCount), laps),
    [lapDeletions, shownDeletionCount, laps],
  );

  const timedOrder = useMemo(() => {
    const activeDriverNumbers = new Set<number>();
    drivers.forEach((d) => activeDriverNumbers.add(d.driver_number));
    posMap.forEach((_, driverNumber) => activeDriverNumbers.add(driverNumber));
    const fieldSize = Math.max(activeDriverNumbers.size, drivers.length);
    const eliminatedTotal = Math.max(0, fieldSize - Q3_GRID_SIZE);
    const q1EliminationCount = Math.floor(eliminatedTotal / 2);
    const q2EliminationCount = eliminatedTotal - q1EliminationCount;

    const referenceAt = (driverNumber: number) =>
      referenceOrderMap.get(driverNumber) ?? Number.MAX_SAFE_INTEGER;

    const isQuali = isQualiSession(sessionName ?? "");
    const q2StartAbs =
      isQuali && qualiPhaseStarts.q2StartMs !== null
        ? sessionStartMs + qualiPhaseStarts.q2StartMs
        : null;
    const q3StartAbs =
      isQuali && qualiPhaseStarts.q3StartMs !== null
        ? sessionStartMs + qualiPhaseStarts.q3StartMs
        : null;
    // Each qualifying part starts with a clean timing sheet: only laps begun
    // after the current part started count for the active drivers.
    const phaseWindows = {
      q2StartAbs,
      q3StartAbs,
      currentFromAbs: q3StartAbs ?? q2StartAbs ?? Number.NEGATIVE_INFINITY,
    };

    const rankAt = (fromAbsMs: number, cutoffAbsMs: number) => {
      const bestByDriver = new Map<number, number>();
      for (const lap of timedLaps) {
        if (lap.endMs > cutoffAbsMs) break;
        if (lap.startMs < fromAbsMs) continue;
        if (deletedLaps.has(lapKey(lap))) continue;
        const prev = bestByDriver.get(lap.driver_number);
        if (prev === undefined || lap.lap_duration < prev) {
          bestByDriver.set(lap.driver_number, lap.lap_duration);
        }
      }

      return [...activeDriverNumbers].sort((a, b) => {
        const aBest = bestByDriver.get(a) ?? null;
        const bBest = bestByDriver.get(b) ?? null;
        if (aBest !== null && bBest !== null && aBest !== bBest)
          return aBest - bBest;
        if (aBest !== null && bBest === null) return -1;
        if (aBest === null && bBest !== null) return 1;
        return referenceAt(a) - referenceAt(b);
      });
    };

    const currentOrder = rankAt(phaseWindows.currentFromAbs, currentT);

    if (!isQuali || !qualiPhase) {
      return {
        order: currentOrder,
        eliminatedQ1: [] as number[],
        eliminatedQ2: [] as number[],
        phaseWindows,
      };
    }

    const q1Completed =
      qualiPhaseStarts.q2StartMs !== null || qualiPhaseStarts.q1EndMs !== null;

    if (!q1Completed) {
      return {
        order: currentOrder,
        eliminatedQ1: [] as number[],
        eliminatedQ2: [] as number[],
        phaseWindows,
      };
    }

    const q1CutoffAbs =
      qualiPhaseStarts.q2StartMs !== null
        ? sessionStartMs + Math.max(0, qualiPhaseStarts.q2StartMs - 1)
        : qualiPhaseStarts.q1EndMs !== null
          ? sessionStartMs + Math.max(0, qualiPhaseStarts.q1EndMs)
          : currentT;
    const q1Ranking = rankAt(Number.NEGATIVE_INFINITY, q1CutoffAbs);
    const eliminatedQ1 = q1Ranking.slice(
      Math.max(0, q1Ranking.length - q1EliminationCount),
    );

    const q2Completed =
      qualiPhaseStarts.q3StartMs !== null || qualiPhaseStarts.q2EndMs !== null;

    if (!q2Completed) {
      const active = currentOrder.filter((n) => !eliminatedQ1.includes(n));
      return {
        order: [...active, ...eliminatedQ1],
        eliminatedQ1,
        eliminatedQ2: [] as number[],
        phaseWindows,
      };
    }

    const q2CutoffAbs =
      qualiPhaseStarts.q3StartMs !== null
        ? sessionStartMs + Math.max(0, qualiPhaseStarts.q3StartMs - 1)
        : qualiPhaseStarts.q2EndMs !== null
          ? sessionStartMs + Math.max(0, qualiPhaseStarts.q2EndMs)
          : currentT;
    const q2Ranking = rankAt(
      q2StartAbs ?? Number.NEGATIVE_INFINITY,
      q2CutoffAbs,
    ).filter((n) => !eliminatedQ1.includes(n));
    const eliminatedQ2 = q2Ranking.slice(
      Math.max(0, q2Ranking.length - q2EliminationCount),
    );
    const active = currentOrder.filter(
      (n) => !eliminatedQ1.includes(n) && !eliminatedQ2.includes(n),
    );

    return {
      order: [...active, ...eliminatedQ2, ...eliminatedQ1],
      eliminatedQ1,
      eliminatedQ2,
      phaseWindows,
    };
  }, [
    drivers,
    posMap,
    timedLaps,
    deletedLaps,
    currentT,
    referenceOrderMap,
    sessionName,
    qualiPhase,
    qualiPhaseStarts.q2StartMs,
    qualiPhaseStarts.q3StartMs,
    qualiPhaseStarts.q1EndMs,
    qualiPhaseStarts.q2EndMs,
    sessionStartMs,
  ]);

  const completedLaps = useMemo(
    () =>
      timedLaps.slice(
        0,
        upperBoundByValue(timedLaps, currentT, (lap) => lap.endMs),
      ),
    [timedLaps, currentT],
  );

  // Laps shown in the timing columns. In qualifying each part resets the
  // sheet: active drivers only show laps from the current part, while
  // eliminated drivers keep the laps from the part they were knocked out in.
  const timingLaps = useMemo(() => {
    const { q2StartAbs, q3StartAbs, currentFromAbs } = timedOrder.phaseWindows;
    if (q2StartAbs === null && q3StartAbs === null) return completedLaps;

    const eliminatedQ1 = new Set(timedOrder.eliminatedQ1);
    const eliminatedQ2 = new Set(timedOrder.eliminatedQ2);
    return completedLaps.filter((lap) => {
      const { startMs } = lap;
      if (eliminatedQ1.has(lap.driver_number)) {
        return q2StartAbs === null || startMs < q2StartAbs;
      }
      if (eliminatedQ2.has(lap.driver_number)) {
        return (
          (q2StartAbs === null || startMs >= q2StartAbs) &&
          (q3StartAbs === null || startMs < q3StartAbs)
        );
      }
      return startMs >= currentFromAbs;
    });
  }, [completedLaps, timedOrder]);

  // Session-best references (purple) only consider the current qualifying part.
  const currentPartLaps = useMemo(() => {
    const { currentFromAbs } = timedOrder.phaseWindows;
    if (!Number.isFinite(currentFromAbs)) return completedLaps;
    return completedLaps.filter((lap) => lap.startMs >= currentFromAbs);
  }, [completedLaps, timedOrder]);

  const lastLapMap = useMemo(() => {
    const m = new Map<number, Lap>();
    for (const l of timingLaps) {
      const prev = m.get(l.driver_number);
      if (!prev || l.lap_number > prev.lap_number) m.set(l.driver_number, l);
    }
    return m;
  }, [timingLaps]);

  const lapStartIndex = useMemo(
    () =>
      buildDriverTimeIndex(
        laps.filter((l) => !!l.date_start),
        (l) => new Date(l.date_start!).getTime(),
      ),
    [laps],
  );

  // Lap numbers rise with start time, so the latest started lap is the
  // current one.
  const currentLapMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const [driverNumber, lap] of latestPerDriverAt(
      lapStartIndex,
      currentT,
    )) {
      if (lap.lap_number > 0) m.set(driverNumber, lap.lap_number);
    }
    return m;
  }, [lapStartIndex, currentT]);

  const bestLapMap = useMemo(() => {
    const m = new Map<number, Lap & { lap_duration: number }>();
    for (const lap of timingLaps) {
      if (lap.lap_duration === null || deletedLaps.has(lapKey(lap))) continue;
      const prev = m.get(lap.driver_number);
      if (
        !prev ||
        lap.lap_duration < prev.lap_duration ||
        (lap.lap_duration === prev.lap_duration &&
          lap.lap_number < prev.lap_number)
      ) {
        m.set(lap.driver_number, lap as Lap & { lap_duration: number });
      }
    }
    return m;
  }, [timingLaps, deletedLaps]);

  // Session-best sector times and lap times
  const sessionBest = useMemo(() => {
    let s1: number | null = null,
      s2: number | null = null,
      s3: number | null = null;
    let lap: number | null = null;
    for (const l of currentPartLaps) {
      if (
        l.duration_sector_1 !== null &&
        (s1 === null || l.duration_sector_1 < s1)
      )
        s1 = l.duration_sector_1;
      if (
        l.duration_sector_2 !== null &&
        (s2 === null || l.duration_sector_2 < s2)
      )
        s2 = l.duration_sector_2;
      if (
        l.duration_sector_3 !== null &&
        (s3 === null || l.duration_sector_3 < s3)
      )
        s3 = l.duration_sector_3;
      if (
        l.lap_duration !== null &&
        !deletedLaps.has(lapKey(l)) &&
        (lap === null || l.lap_duration < lap)
      )
        lap = l.lap_duration;
    }
    return { s1, s2, s3, lap };
  }, [currentPartLaps, deletedLaps]);

  const sessionBestOwners = useMemo(() => {
    let s1: SessionBestOwner | null = null;
    let s2: SessionBestOwner | null = null;
    let s3: SessionBestOwner | null = null;
    for (const lap of currentPartLaps) {
      if (
        lap.duration_sector_1 !== null &&
        (s1 === null || lap.duration_sector_1 < s1.time)
      ) {
        s1 = {
          driverNumber: lap.driver_number,
          lapNumber: lap.lap_number,
          time: lap.duration_sector_1,
        };
      }
      if (
        lap.duration_sector_2 !== null &&
        (s2 === null || lap.duration_sector_2 < s2.time)
      ) {
        s2 = {
          driverNumber: lap.driver_number,
          lapNumber: lap.lap_number,
          time: lap.duration_sector_2,
        };
      }
      if (
        lap.duration_sector_3 !== null &&
        (s3 === null || lap.duration_sector_3 < s3.time)
      ) {
        s3 = {
          driverNumber: lap.driver_number,
          lapNumber: lap.lap_number,
          time: lap.duration_sector_3,
        };
      }
    }
    return { s1, s2, s3 };
  }, [currentPartLaps]);

  // Starting tyre: compound from the driver's first stint (stint_number === 1,
  // per the OpenF1 stints schema). Falls back to the lowest lap_start if a
  // session lacks a stint_number 1 record.
  const startCompoundMap = useMemo(() => {
    const first = new Map<number, { rank: number; compound: string }>();
    for (const s of stints ?? []) {
      const rank = s.stint_number === 1 ? -1 : s.lap_start;
      const prev = first.get(s.driver_number);
      if (!prev || rank < prev.rank)
        first.set(s.driver_number, { rank, compound: s.compound });
    }
    return new Map([...first.entries()].map(([n, v]) => [n, v.compound]));
  }, [stints]);

  // Personal-best sectors per driver (across all laps up to currentT)
  const personalBestMap = useMemo(() => {
    const m = new Map<
      number,
      { s1: number | null; s2: number | null; s3: number | null }
    >();
    for (const l of timingLaps) {
      const pb = m.get(l.driver_number) ?? { s1: null, s2: null, s3: null };
      if (
        l.duration_sector_1 !== null &&
        (pb.s1 === null || l.duration_sector_1 < pb.s1)
      )
        pb.s1 = l.duration_sector_1;
      if (
        l.duration_sector_2 !== null &&
        (pb.s2 === null || l.duration_sector_2 < pb.s2)
      )
        pb.s2 = l.duration_sector_2;
      if (
        l.duration_sector_3 !== null &&
        (pb.s3 === null || l.duration_sector_3 < pb.s3)
      )
        pb.s3 = l.duration_sector_3;
      m.set(l.driver_number, pb);
    }
    return m;
  }, [timingLaps]);

  // Each driver's best lap time set before their most recent completed lap,
  // used to classify a freshly-set lap as an improvement, regression, or
  // new session/personal best.
  const priorBestLapMap = useMemo(() => {
    const lastLapNumberByDriver = new Map<number, number>();
    for (const l of timingLaps) {
      const prev = lastLapNumberByDriver.get(l.driver_number) ?? -1;
      if (l.lap_number > prev)
        lastLapNumberByDriver.set(l.driver_number, l.lap_number);
    }
    const priorByDriver = new Map<number, number>();
    for (const l of timingLaps) {
      if (l.lap_duration === null || deletedLaps.has(lapKey(l))) continue;
      if (l.lap_number === lastLapNumberByDriver.get(l.driver_number)) continue;
      const prev = priorByDriver.get(l.driver_number);
      if (prev === undefined || l.lap_duration < prev) {
        priorByDriver.set(l.driver_number, l.lap_duration);
      }
    }
    return priorByDriver;
  }, [timingLaps, deletedLaps]);

  const retiredDrivers = useMemo(() => {
    return deriveRetiredDrivers({
      positions,
      laps,
      raceControl,
      currentT,
      isRaceSession: isRaceSession(sessionName),
    });
  }, [positions, laps, raceControl, currentT, sessionName]);

  const finishedDrivers = useMemo(() => {
    return deriveFinishedDrivers({
      laps,
      chequeredAbsMs:
        chequeredMs !== null && sessionStartMs
          ? sessionStartMs + chequeredMs
          : null,
      currentT,
      isRaceSession:
        isRaceSession(sessionName) && !isTimedSession(sessionName ?? ""),
      isTimedSession: isTimedSession(sessionName ?? ""),
      retiredDrivers,
    });
  }, [
    laps,
    chequeredMs,
    sessionStartMs,
    currentT,
    sessionName,
    retiredDrivers,
  ]);

  const sorted = useMemo<SortedRow[]>(() => {
    const timed = isTimedSession(sessionName ?? "");
    if (timed) {
      return timedOrder.order.map((driverNumber, idx) => {
        let eliminatedPhase: QualiPhase | null = null;
        if (timedOrder.eliminatedQ2.includes(driverNumber)) {
          eliminatedPhase = "Q2";
        } else if (timedOrder.eliminatedQ1.includes(driverNumber)) {
          eliminatedPhase = "Q1";
        }

        return {
          driverNumber,
          displayPosition: idx + 1,
          eliminatedPhase,
        };
      });
    }

    const activeDriverNumbers = new Set<number>();
    drivers.forEach((driver) => activeDriverNumbers.add(driver.driver_number));
    posMap.forEach((_, driverNumber) => activeDriverNumbers.add(driverNumber));
    startPosMap.forEach((_, driverNumber) =>
      activeDriverNumbers.add(driverNumber),
    );
    gridMap.forEach((_, driverNumber) => activeDriverNumbers.add(driverNumber));

    return [...activeDriverNumbers]
      .sort(
        (a, b) =>
          (posMap.get(a) ??
            referenceOrderMap.get(a) ??
            Number.MAX_SAFE_INTEGER) -
          (posMap.get(b) ??
            referenceOrderMap.get(b) ??
            Number.MAX_SAFE_INTEGER),
      )
      .map((driverNumber, idx) => ({
        driverNumber,
        displayPosition:
          posMap.get(driverNumber) ??
          startPosMap.get(driverNumber) ??
          gridMap.get(driverNumber) ??
          idx + 1,
        eliminatedPhase: null,
      }));
  }, [
    drivers,
    gridMap,
    posMap,
    referenceOrderMap,
    sessionName,
    startPosMap,
    timedOrder,
  ]);

  const leaderBestLap = useMemo(() => {
    const leader = sorted[0];
    if (!leader) return null;
    return bestLapMap.get(leader.driverNumber)?.lap_duration ?? null;
  }, [sorted, bestLapMap]);

  const timingCellSnapshots = useMemo(
    () =>
      sorted.map((row, idx) => {
        const num = row.driverNumber;
        const lastLap = lastLapMap.get(num) ?? null;
        const bestLap = bestLapMap.get(num) ?? null;
        const pos = row.displayPosition;
        const timedGap =
          leaderBestLap !== null && bestLap?.lap_duration !== undefined
            ? Math.max(0, bestLap.lap_duration - leaderBestLap)
            : null;
        let gapValue: TimingDisplayValue =
          intMap.get(num)?.gap_to_leader ?? null;
        if (isTimedSession(sessionName ?? "")) {
          gapValue = pos === 1 ? 0 : timedGap;
        }
        const previousDriverNumber = sorted[idx - 1]?.driverNumber ?? null;
        const previousBestLap =
          previousDriverNumber !== null
            ? (bestLapMap.get(previousDriverNumber)?.lap_duration ?? null)
            : null;
        let intervalValue: TimingDisplayValue =
          intMap.get(num)?.interval ?? null;
        if (isTimedSession(sessionName ?? "")) {
          intervalValue =
            previousBestLap !== null && bestLap?.lap_duration !== undefined
              ? Math.max(0, bestLap.lap_duration - previousBestLap)
              : null;
        }

        return {
          driverNumber: num,
          bestLapDisplay: fmtTime(bestLap?.lap_duration ?? null),
          lastLapDisplay: fmtTime(lastLap?.lap_duration ?? null),
          gapDisplay: fmtGap(gapValue),
          intervalDisplay: fmtInterval(intervalValue),
          gapValue: typeof gapValue === "number" ? gapValue : null,
          intervalValue:
            typeof intervalValue === "number" ? intervalValue : null,
        };
      }),
    [bestLapMap, intMap, lastLapMap, leaderBestLap, sessionName, sorted],
  );

  // Declared before the snapshot effect so it runs first in the same commit.
  useEffect(() => {
    const last = lastPlayheadRef.current;
    const delta = sessionTimeMs - last.t;
    if (
      sessionStartMs !== last.start ||
      delta < 0 ||
      delta > TIMING_SEEK_JUMP_MS
    ) {
      seekPendingRef.current = true;
    }
    lastPlayheadRef.current = { t: sessionTimeMs, start: sessionStartMs };
  }, [sessionTimeMs, sessionStartMs]);

  useEffect(() => {
    const prev = seekPendingRef.current ? null : timingCellSnapshotRef.current;
    const nextSnapshot: Record<string, string | number | null> = {};
    const activeKeys = new Set<string>();

    if (prev === null) {
      // First render or a seek: re-baseline without flashing or colouring,
      // and drop any highlight left over from before the jump.
      seekPendingRef.current = false;
      for (const timerId of timingCellTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      timingCellTimersRef.current.clear();
      setTimingCellHighlights((current) =>
        Object.keys(current).length === 0 ? current : {},
      );
      setTimingCellTones((current) =>
        Object.keys(current).length === 0 ? current : {},
      );
      for (const snapshot of timingCellSnapshots) {
        const driverKey = String(snapshot.driverNumber);
        nextSnapshot[`${driverKey}:bestLap`] = snapshot.bestLapDisplay;
        nextSnapshot[`${driverKey}:lastLap`] = snapshot.lastLapDisplay;
        nextSnapshot[`${driverKey}:gap`] = snapshot.gapValue;
        nextSnapshot[`${driverKey}:interval`] = snapshot.intervalValue;
      }
      timingCellSnapshotRef.current = nextSnapshot;
      return;
    }

    for (const snapshot of timingCellSnapshots) {
      const driverKey = String(snapshot.driverNumber);
      for (const field of ["bestLap", "lastLap", "gap", "interval"] as const) {
        const key = `${driverKey}:${field}`;
        activeKeys.add(key);
        const nextValue =
          field === "bestLap"
            ? snapshot.bestLapDisplay
            : field === "lastLap"
              ? snapshot.lastLapDisplay
              : field === "gap"
                ? snapshot.gapValue
                : snapshot.intervalValue;
        nextSnapshot[key] = nextValue;

        if (prev?.[key] === nextValue) continue;

        if (field === "gap" || field === "interval") {
          const previousValue = prev?.[key];
          if (
            typeof previousValue === "number" &&
            typeof nextValue === "number"
          ) {
            const tone: TimingCellTrend | null =
              nextValue < previousValue
                ? "green"
                : nextValue > previousValue
                  ? "red"
                  : null;
            if (tone !== null) {
              setTimingCellTones((current) => {
                if (current[key] === tone) return current;
                return { ...current, [key]: tone };
              });
              const toneTimerKey = `${key}:tone`;
              const existingToneTimer =
                timingCellTimersRef.current.get(toneTimerKey);
              if (existingToneTimer !== undefined) {
                window.clearTimeout(existingToneTimer);
              }
              timingCellTimersRef.current.set(
                toneTimerKey,
                window.setTimeout(() => {
                  setTimingCellTones((current) => {
                    if (!(key in current)) return current;
                    const next = { ...current };
                    delete next[key];
                    return next;
                  });
                  timingCellTimersRef.current.delete(toneTimerKey);
                }, TIMING_CELL_TONE_MS),
              );
            }
          }
          continue;
        }

        const existingTimer = timingCellTimersRef.current.get(key);
        if (existingTimer !== undefined) {
          window.clearTimeout(existingTimer);
        }

        setTimingCellHighlights((current) => ({
          ...current,
          [key]: Date.now(),
        }));

        const timerId = window.setTimeout(() => {
          setTimingCellHighlights((current) => {
            if (!(key in current)) return current;
            const next = { ...current };
            delete next[key];
            return next;
          });
          timingCellTimersRef.current.delete(key);
        }, TIMING_CELL_FLASH_MS);

        timingCellTimersRef.current.set(key, timerId);
      }
    }

    if (prev) {
      for (const key of Object.keys(prev)) {
        if (activeKeys.has(key)) continue;
        for (const timerKey of [key, `${key}:tone`]) {
          const timerId = timingCellTimersRef.current.get(timerKey);
          if (timerId !== undefined) {
            window.clearTimeout(timerId);
            timingCellTimersRef.current.delete(timerKey);
          }
        }
        setTimingCellHighlights((current) => {
          if (!(key in current)) return current;
          const next = { ...current };
          delete next[key];
          return next;
        });
        setTimingCellTones((current) => {
          if (!(key in current)) return current;
          const next = { ...current };
          delete next[key];
          return next;
        });
      }
    }

    timingCellSnapshotRef.current = nextSnapshot;
  }, [timingCellSnapshots]);

  useEffect(
    () => () => {
      for (const timerId of timingCellTimersRef.current.values()) {
        window.clearTimeout(timerId);
      }
      timingCellTimersRef.current.clear();
    },
    [],
  );

  const timingCellFlashClass = (
    driverNumber: number,
    field: TimingHighlightField,
  ) => {
    return timingCellHighlights[`${driverNumber}:${field}`]
      ? "bg-fg/[0.035]"
      : "";
  };

  const timingCellToneClass = (
    driverNumber: number,
    field: Exclude<TimingHighlightField, "bestLap" | "lastLap">,
  ) => {
    const tone = timingCellTones[`${driverNumber}:${field}`];
    if (tone === "green") return "text-green-fg";
    if (tone === "red") return "text-red";
    return "text-muted";
  };

  const timingCellToneStyle = (
    driverNumber: number,
    field: Exclude<TimingHighlightField, "bestLap" | "lastLap">,
  ): CSSProperties | undefined => {
    const tone = timingCellTones[`${driverNumber}:${field}`];
    if (tone === "green") return { color: TOKEN_HEX.greenFg, fontWeight: 700 };
    if (tone === "red") return { color: TOKEN_HEX.red, fontWeight: 700 };
    return undefined;
  };

  const hasSectorReference = Boolean(
    sessionBestOwners.s1 || sessionBestOwners.s2 || sessionBestOwners.s3,
  );
  const leaderboardDense = dense && fullWidthTable;
  const headerCellClass = leaderboardDense ? TH_COMPACT : TH;

  const driverColClass = compactDriverColumn
    ? `${headerCellClass} text-left w-[4.75rem] min-[390px]:w-[5.25rem] sm:w-[4.5rem] lg:w-[4.75rem]`
    : `${headerCellClass} text-left w-[5.25rem] min-[390px]:w-[5.75rem] sm:w-[5rem] lg:w-[5.25rem]`;

  const sectorBarWidthClass = wideSectors ? "w-14" : "w-7";
  let rowCellPad = "py-3";
  if (leaderboardDense) rowCellPad = "py-0.5";
  else if (dense) rowCellPad = "py-0";
  const sectorHeaderWidthClass = wideSectors
    ? "w-[4rem] lg:w-[4.5rem]"
    : "w-[2.8rem] lg:w-[3rem]";
  const trackerTelemetryColumnsClass = compactDriverColumn && !fullWidthTable;
  const speedColumnClass = trackerTelemetryColumnsClass
    ? "hidden md:table-cell"
    : "hidden lg:table-cell";
  const gearColumnClass = trackerTelemetryColumnsClass
    ? "hidden md:table-cell"
    : "hidden lg:table-cell";
  const rpmColumnClass = trackerTelemetryColumnsClass
    ? "hidden md:table-cell"
    : "hidden lg:table-cell";
  const pedalColumnClass = trackerTelemetryColumnsClass
    ? "hidden md:table-cell"
    : "hidden lg:table-cell";
  const drsColumnClass = trackerTelemetryColumnsClass
    ? "hidden md:table-cell"
    : "hidden lg:table-cell";
  const telemetryPadClass = compactDriverColumn ? "px-1" : "px-2";
  const telemetryCenterPadClass = compactDriverColumn ? "px-0.5" : "px-1";
  const pedalHeaderWidthClass = compactDriverColumn ? "w-[5rem]" : "w-[6rem]";
  const drsHeaderWidthClass = compactDriverColumn ? "w-[2.5rem]" : "w-[3rem]";
  const showCombinedDrs = showDrs && columns.drs;
  const independentMobileTelemetry = dense && showDenseMobileTelemetry;
  // Sized to CombinedTelemetry's fixed-width parts (~9.6rem, ~11.75rem with
  // the DRS badge) so the badge sits right after the pedal bars.
  const combinedTelemetryWidthClass = showCombinedDrs
    ? "w-[12rem] min-w-[12rem]"
    : "w-[10rem] min-w-[10rem]";
  const tableMinWidthClass = showTelemetry
    ? compactDriverColumn
      ? "min-w-[62rem]"
      : "min-w-[70rem]"
    : compactDriverColumn
      ? "min-w-[52rem]"
      : "min-w-[58rem]";

  const statusBadgeClass = dense
    ? "inline-flex h-3 items-center px-0.5 text-micro leading-none"
    : "inline-block text-micro px-1 py-0.5";
  let rowHeightClass = showTelemetry && !dense ? "h-auto sm:h-11" : "h-11";
  if (fullWidthTable) rowHeightClass = "h-8";
  else if (dense) rowHeightClass = "h-[30px]";

  const historyCellPad: TimingHistoryCellPad = dense ? "default" : "defaultLoose";
  const gapHistoryCellPad: TimingHistoryCellPad = dense ? "gap" : "gapLoose";
  const sectorHistoryCellPad: TimingHistoryCellPad = wideSectors
    ? dense ? "sectorWide" : "sectorWideLoose"
    : dense ? "sector" : "sectorLoose";
  const driverHistoryCellPad: TimingHistoryCellPad = dense ? "driver" : "driverLoose";

  const timingStripClass = "border-b border-panel bg-surface/80";
  const timingHeaderRowClass = TRACKER_HEADER_ROW;
  const timingRowBaseClass = TRACKER_ROW;
  const mobilePositionColumnClass =
    responsiveColumnClass(showMobilePositionColumn, columns.position);
  const mobileDriverColumnClass =
    responsiveColumnClass(showMobileDriverColumn, columns.driver);
  const mobileAlertsColumnClass =
    responsiveColumnClass(showMobileAlertsColumn, columns.alerts);
  const mobileBestLapColumnClass =
    responsiveColumnClass(showMobileBestLapColumn, columns.bestLap);
  const mobileLastLapColumnClass =
    responsiveColumnClass(showMobileLastLapColumn, columns.lastLap);
  const mobileGapColumnClass =
    responsiveColumnClass(showMobileGapColumn, columns.gap);
  const mobilePosDeltaColumnClass =
    responsiveColumnClass(showMobilePosDeltaColumn, columns.posDelta);
  const mobileTyreColumnClass =
    responsiveColumnClass(showMobileTyreColumn, columns.tyre);
  const mobilePitCountColumnClass =
    responsiveColumnClass(showMobilePitCountColumn, columns.pit);
  const mobileIntervalColumnClass =
    responsiveColumnClass(showMobileIntervalColumn, showIntervalColumn && columns.interval);
  const mobileCurrentLapColumnClass =
    responsiveColumnClass(showMobileCurrentLapColumn, columns.currentLap);
  const mobileS1ColumnClass =
    responsiveColumnClass(showMobileSectorsColumns && showMobileS1Column, columns.s1);
  const mobileS2ColumnClass =
    responsiveColumnClass(showMobileSectorsColumns && showMobileS2Column, columns.s2);
  const mobileS3ColumnClass =
    responsiveColumnClass(showMobileSectorsColumns && showMobileS3Column, columns.s3);

  usePinnedMobileHeader(tableRef, headerRowRef, mobileStickyTopRef, [
    isLoading,
    sorted.length,
  ]);

  useEffect(() => {
    if (prevSelectedDriverRef.current === selectedDriver) return;
    prevSelectedDriverRef.current = selectedDriver;
    if (!motionEnabled()) return;
    if (selectedDriver === null) return;

    const row = tableRef.current?.querySelector<HTMLTableRowElement>(
      `[data-driver-row="${selectedDriver}"]`,
    );
    const animation = animateMotion(
      row,
      tabSwapMotion({
        scale: [1, 1.015, 1],
        translateY: [0, -1, 0],
        duration: 260,
      }),
    );
    return () => {
      animation?.revert();
    };
  }, [selectedDriver]);

  if (isLoading) {
    return (
      <div className="p-3 sm:p-4">
        <div className="rounded-sm border border-panel bg-surface px-3 py-3 sm:px-4">
          <div className="text-caption font-black uppercase tracking-caps text-f1red">
            Loading timing data
          </div>
          <div className="mt-1 text-xs text-muted">
            Pulling positions, gaps, and sector references.
          </div>
        </div>
      </div>
    );
  }
  if (sorted.length === 0) {
    return (
      <div className="p-3 sm:p-4">
        <div className="rounded-sm border border-panel bg-surface px-3 py-3 sm:px-4">
          <div className="text-caption font-black uppercase tracking-caps text-fg">
            {sessionStartMs ? "Waiting for timing" : "No session selected"}
          </div>
          <div className="mt-1 text-xs text-muted">
            {sessionStartMs
              ? "Scrub forward or wait for the first classified samples."
              : "Choose an event and session to populate the timing tower."}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="panel-scroll md:flex md:flex-col">
      {!dense && (
        <div className={timingStripClass + " px-2 py-2 sm:px-3"}>
          {hasSectorReference ? (
            <>
              <div className="grid grid-cols-1 gap-1.5 min-[360px]:grid-cols-3 sm:gap-2">
                {(
                  [
                    ["S1", sessionBestOwners.s1],
                    ["S2", sessionBestOwners.s2],
                    ["S3", sessionBestOwners.s3],
                  ] as const
                ).map(([label, best]) => {
                  const driver = best
                    ? driverByNumber.get(best.driverNumber)
                    : undefined;
                  const color = teamColor(driver?.team_colour);
                  return (
                    <div
                      key={label}
                      className="flex min-w-0 items-center gap-1.5 border border-panel bg-track px-1.5 py-1 sm:gap-2 sm:px-2"
                      title={
                        best
                          ? `${label} ${formatTimeSeconds(best.time) ?? "—"} · ${driver?.full_name ?? best.driverNumber} · Lap ${best.lapNumber}`
                          : `${label} not set yet`
                      }
                    >
                      <span className="bg-purple px-1.5 py-0.5 text-tiny font-black uppercase tracking-widest text-purple-on">
                        {label}
                      </span>
                      {best ? (
                        <>
                          <span
                            className="min-w-0 truncate font-black text-caption uppercase tracking-widest sm:text-small sm:tracking-widest"
                            style={{ color }}
                          >
                            {driver?.name_acronym ?? best.driverNumber}
                          </span>
                          <span className="ml-auto shrink-0 font-mono text-tiny tabular-nums text-fg sm:text-caption">
                            {formatTimeSeconds(best.time) ?? "—"}
                          </span>
                        </>
                      ) : (
                        <span className="truncate text-tiny uppercase tracking-widest text-muted sm:text-caption sm:tracking-caps">
                          Waiting
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2 rounded-sm border border-panel bg-track px-2 py-2">
              <span className="bg-purple px-1.5 py-0.5 text-tiny font-black uppercase tracking-widest text-purple-on shrink-0">
                Sectors
              </span>
              <div className="min-w-0">
                <div className="text-caption font-black uppercase tracking-caps text-fg">
                  First timed lap pending
                </div>
                <div className="text-caption text-muted">
                  Sector references will appear as soon as timed laps are
                  registered.
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      <div className="overflow-x-auto md:min-h-0 md:flex-1">
        <table
          ref={tableRef}
          className={`${fullWidthTable ? "w-full" : "w-max min-w-full"} ${tableMinWidthClass} border-collapse table-auto md:h-full`}
        >
          <thead className="md:h-0">
            <tr ref={headerRowRef} className={timingHeaderRowClass}>
              {(columns.position || showMobilePositionColumn) && (
                <th
                  className={`${mobilePositionColumnClass} ${headerCellClass} text-left w-8`}
                >
                  P
                </th>
              )}
              {(columns.driver || showMobileDriverColumn) && (
                <th className={`${mobileDriverColumnClass} ${driverColClass}`}>
                  Driver
                </th>
              )}
              {(columns.alerts || showMobileAlertsColumn) && (
                <th
                  aria-label={fullWidthTable ? undefined : "Alerts"}
                  title={fullWidthTable ? undefined : "Alerts"}
                  className={`${mobileAlertsColumnClass} ${headerCellClass} ${fullWidthTable ? "text-center w-[2rem] lg:w-[2.25rem]" : "!px-0 text-center w-[1.5rem] lg:w-[1.75rem]"}`}
                >
                  {fullWidthTable ? "Alerts" : "!"}
                </th>
              )}
              {(columns.bestLap || showMobileBestLapColumn) && (
                <th
                  className={`${mobileBestLapColumnClass} ${headerCellClass} text-right w-[4.25rem] min-[390px]:w-[4.75rem] sm:w-[5rem]`}
                >
                  Best Lap
                </th>
              )}
              {(columns.lastLap || showMobileLastLapColumn) && (
                <th
                  className={`${mobileLastLapColumnClass} ${headerCellClass} text-right w-[4.25rem] min-[390px]:w-[4.75rem] sm:w-[5rem]`}
                >
                  Last Lap
                </th>
              )}
              {(columns.gap || showMobileGapColumn) && (
                <th
                  className={`${mobileGapColumnClass} ${headerCellClass} text-right w-[4.25rem] min-[390px]:w-[4.75rem] sm:w-[5rem]`}
                >
                  Gap
                </th>
              )}
              {((showIntervalColumn && columns.interval) || showMobileIntervalColumn) && (
                <th
                  className={`${mobileIntervalColumnClass} ${headerCellClass} text-right w-[4.25rem] min-[390px]:w-[4.75rem] sm:w-[5rem]`}
                >
                  Interval
                </th>
              )}
              {(columns.s1 || (showMobileSectorsColumns && showMobileS1Column)) && (
                <th
                  className={`${mobileS1ColumnClass} ${headerCellClass} text-center ${sectorHeaderWidthClass}`}
                >
                  S1
                </th>
              )}
              {(columns.s2 || (showMobileSectorsColumns && showMobileS2Column)) && (
                <th
                  className={`${mobileS2ColumnClass} ${headerCellClass} text-center ${sectorHeaderWidthClass}`}
                >
                  S2
                </th>
              )}
              {(columns.s3 || (showMobileSectorsColumns && showMobileS3Column)) && (
                <th
                  className={`${mobileS3ColumnClass} ${headerCellClass} text-center ${sectorHeaderWidthClass}`}
                >
                  S3
                </th>
              )}
              {(columns.posDelta || showMobilePosDeltaColumn) && (
                <th
                  className={`${mobilePosDeltaColumnClass} ${headerCellClass} text-left w-[2.75rem] min-[390px]:w-[2.25rem] sm:w-[2.5rem]`}
                >
                  Pos
                </th>
              )}
              {(columns.tyre || showMobileTyreColumn) && (
                <th
                  className={`${mobileTyreColumnClass} ${headerCellClass} text-left w-[2.25rem] lg:w-[2.5rem]`}
                >
                  Tyre
                </th>
              )}
              {(columns.pit || showMobilePitCountColumn) && (
                <th
                  className={`${mobilePitCountColumnClass} ${headerCellClass} text-center w-[2.25rem] lg:w-[2.5rem]`}
                >
                  Pit
                </th>
              )}
              {(columns.currentLap || showMobileCurrentLapColumn) && (
                <th
                  className={`${mobileCurrentLapColumnClass} ${headerCellClass} text-center w-16`}
                >
                  Lap
                </th>
              )}
              {showTelemetry && combinedTelemetryColumn && (
                <th
                  className={`${headerCellClass} hidden md:table-cell text-left ${combinedTelemetryWidthClass}`}
                >
                  <span className="block leading-none">Telemetry</span>
                  <span className="block text-micro normal-case tracking-normal text-muted leading-none mt-0.5">
                    {speedUnitShort} · Gear · RPM · Thr/Brk
                    {showCombinedDrs ? " · DRS" : ""}
                  </span>
                </th>
              )}
              {showTelemetry && !combinedTelemetryColumn && (
                <>
                  {columns.speed && (
                    <th
                      className={`${headerCellClass} ${speedColumnClass} text-right w-[3rem]`}
                    >
                      <span className="block leading-none">Speed</span>
                      <span className="block text-micro normal-case tracking-normal text-muted leading-none mt-0.5">
                        {speedUnitShort}
                      </span>
                    </th>
                  )}
                  {columns.gear && (
                    <th
                      className={`${headerCellClass} ${gearColumnClass} text-center w-8`}
                    >
                      Gear
                    </th>
                  )}
                  {columns.rpm && (
                    <th
                      className={`${headerCellClass} ${rpmColumnClass} text-right w-[3.5rem]`}
                    >
                      RPM
                    </th>
                  )}
                  {columns.thrBrk && (
                    <th
                      className={`${headerCellClass} ${pedalColumnClass} text-center ${pedalHeaderWidthClass}`}
                    >
                      Thr/Brk
                    </th>
                  )}
                  {showDrs && columns.drs && (
                    <th
                      className={`${headerCellClass} ${drsColumnClass} text-center ${drsHeaderWidthClass}`}
                    >
                      DRS
                    </th>
                  )}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, idx) => {
              const num = row.driverNumber;
              const pos = row.displayPosition;
              const driver = driverByNumber.get(num);
              const intData = intMap.get(num);
              const eliminated = row.eliminatedPhase !== null;
              const isRetired = retiredDrivers.has(num);
              const disabledColor = eliminated || isRetired;
              const color = disabledColor
                ? "#6b7280"
                : teamColor(driver?.team_colour);
              const inPit = pittingNow.has(num);
              const penaltyMarker = penaltyStatusByDriver.get(num) ?? null;
              const penaltyStatus = penaltyMarker?.status ?? null;
              const markerDetail = penaltyMarker?.detail ?? null;
              const hasInvestigationMarker =
                penaltyStatus === "investigating" || penaltyStatus === "noted";
              const hasPenaltyMarker = penaltyStatus === "penalty";
              const investigationTitle = markerDetail
                ? `Under investigation: ${markerDetail}`
                : "Under investigation";
              const penaltyTitle = markerDetail
                ? `Penalty issued: ${markerDetail}`
                : "Penalty issued";
              const lastLap = lastLapMap.get(num) ?? null;
              const lastLapDeleted =
                lastLap !== null && deletedLaps.has(lapKey(lastLap));
              const bestLap = bestLapMap.get(num) ?? null;
              const currentLap = currentLapMap.get(num) ?? null;
              const car = carData?.get(num) ?? null;
              const mobileDriverLabel = driver?.name_acronym ?? num;
              const driverLabel = showFullLastName
                ? displayLastName(driver, num)
                : mobileDriverLabel;
              const speedValue = car
                ? Math.round(toDisplaySpeed(car.speed, metricSystem))
                : null;
              const speedDisplay =
                speedValue !== null
                  ? String(speedValue).padStart(3, "0")
                  : "---";
              const rpmDisplay = car
                ? String(Math.round(car.rpm)).padStart(5, "0")
                : "-----";
              const gearDisplay = car
                ? String(car.n_gear === 0 ? "N" : car.n_gear)
                : "-";
              const pb = personalBestMap.get(num) ?? {
                s1: null,
                s2: null,
                s3: null,
              };

              const t1 = sectorTier(
                lastLap?.duration_sector_1 ?? null,
                sessionBest.s1,
                pb.s1,
              );
              const t2 = sectorTier(
                lastLap?.duration_sector_2 ?? null,
                sessionBest.s2,
                pb.s2,
              );
              const t3 = sectorTier(
                lastLap?.duration_sector_3 ?? null,
                sessionBest.s3,
                pb.s3,
              );
              const lapTier = lapTimeTier(
                bestLap?.lap_duration ?? null,
                sessionBest.lap,
                bestLap?.lap_duration ?? null,
              );

              const startPos = gridMap.get(num) ?? startPosMap.get(num) ?? null;
              const gained = startPos !== null ? startPos - pos : null;
              const retired = isRetired;
              const selected = selectedDriver === num;

              const timedGap =
                leaderBestLap !== null && bestLap?.lap_duration !== undefined
                  ? Math.max(0, bestLap.lap_duration - leaderBestLap)
                  : null;
              let gapValue: TimingDisplayValue = intData?.gap_to_leader ?? null;
              if (isTimedSession(sessionName ?? "")) {
                gapValue = pos === 1 ? 0 : timedGap;
              }
              const previousDriverNumber =
                sorted[idx - 1]?.driverNumber ?? null;
              const previousBestLap =
                previousDriverNumber !== null
                  ? (bestLapMap.get(previousDriverNumber)?.lap_duration ?? null)
                  : null;
              let intervalValue: TimingDisplayValue = intData?.interval ?? null;
              if (isTimedSession(sessionName ?? "")) {
                intervalValue =
                  previousBestLap !== null &&
                  bestLap?.lap_duration !== undefined
                    ? Math.max(0, bestLap.lap_duration - previousBestLap)
                    : null;
              }

              // Check if the last lap is a post-race outlap
              const isOutlap =
                lastLap?.date_start !== undefined &&
                lastLap.date_start !== null &&
                chequeredMs !== undefined &&
                chequeredMs !== null &&
                new Date(lastLap.date_start).getTime() - sessionStartMs >=
                  chequeredMs;

              const lastLapEndMs =
                lastLap?.date_start && lastLap.lap_duration !== null
                  ? new Date(lastLap.date_start).getTime() +
                    lastLap.lap_duration * 1000
                  : null;
              const justSetLap =
                isTimedSession(sessionName ?? "") &&
                lastLapEndMs !== null &&
                currentT >= lastLapEndMs &&
                currentT - lastLapEndMs <= LAP_SET_FLASH_MS;
              const justSetLapDuration =
                justSetLap && lastLap?.lap_duration != null
                  ? lastLap.lap_duration
                  : null;
              const lastLapIsSessionBest =
                justSetLapDuration !== null &&
                sessionBest.lap !== null &&
                justSetLapDuration <= sessionBest.lap + 0.001;
              const priorBestLap = priorBestLapMap.get(num) ?? null;
              const lastLapIsPersonalImprovement =
                justSetLapDuration !== null &&
                priorBestLap !== null &&
                justSetLapDuration < priorBestLap;
              const lastLapIsPersonalRegression =
                justSetLapDuration !== null &&
                priorBestLap !== null &&
                justSetLapDuration >= priorBestLap;

              let rowBg = trackerRowBackground(idx, selected);
              if (!selected && eliminated)
                rowBg = "bg-purple-tint/70 grayscale opacity-60";
              else if (!selected && retired) rowBg = "grayscale opacity-50";

              let lapFlashClass = "";
              if (justSetLap) {
                lapFlashClass = lastLapIsSessionBest
                  ? "bg-purple-tint/55"
                  : lastLapIsPersonalRegression
                    ? "bg-yellow-tint/50"
                    : lastLapIsPersonalImprovement
                      ? "bg-green-tint/45"
                      : "bg-blue-tint/45";
              }

              let statusContent: ReactNode = null;
              if (eliminated) {
                statusContent = (
                  <span
                    title={`Eliminated in ${row.eliminatedPhase}`}
                    className={`inline-flex bg-purple-tint text-purple-fg font-black uppercase tracking-widest ${statusBadgeClass}`}
                  >
                    {fullWidthTable ? `OUT ${row.eliminatedPhase}` : "OUT"}
                  </span>
                );
              } else if (retired) {
                statusContent = (
                  <span
                    className={`hidden min-[390px]:inline-flex bg-red-tint text-red-fg font-black uppercase tracking-widest ${statusBadgeClass}`}
                  >
                    RET
                  </span>
                );
              } else if (finishedDrivers.has(num)) {
                statusContent = (
                  <span
                    role="img"
                    title="Finished"
                    aria-label="Finished"
                    className={`text-transparent font-black uppercase tracking-widest ring-1 ring-inset ring-white/25 ${statusBadgeClass}`}
                    style={CHEQUERED_BADGE_STYLE}
                  >
                    <span aria-hidden="true">FIN</span>
                  </span>
                );
              } else if (isOutlap) {
                statusContent = (
                  <span
                    title="Out lap"
                    className={`bg-line text-fg/80 font-black uppercase tracking-widest ${statusBadgeClass}`}
                  >
                    {fullWidthTable ? "OUTLAP" : "OL"}
                  </span>
                );
              } else if (inPit) {
                statusContent = (
                  <span
                    className={`bg-orange text-orange-on font-black uppercase tracking-widest ${statusBadgeClass}`}
                  >
                    PIT
                  </span>
                );
              }

              let gainedContent: ReactNode;
              if (gained === null || gained === 0) {
                gainedContent = (
                  <span className="inline-flex items-center gap-1 text-muted">
                    <span aria-hidden="true">-</span>
                    <span>0</span>
                  </span>
                );
              } else if (gained > 0) {
                gainedContent = (
                  <span className="inline-flex items-center gap-1 text-green-fg">
                    <span aria-hidden="true">↑</span>
                    <span>{gained}</span>
                  </span>
                );
              } else {
                gainedContent = (
                  <span className="inline-flex items-center gap-1 text-yellow-fg">
                    <span aria-hidden="true">↓</span>
                    <span>{Math.abs(gained)}</span>
                  </span>
                );
              }

              return (
                <tr
                  key={num}
                  data-driver-row={num}
                  onClick={() => onSelectDriver?.(num)}
                  className={`${timingRowBaseClass} ${rowHeightClass} ${onSelectDriver ? "cursor-pointer" : ""} ${rowBg} ${lapFlashClass}`}
                >
                  {/* Position */}
                  {(columns.position || showMobilePositionColumn) && (
                    <td
                      className={`${mobilePositionColumnClass} ${rowCellPad} align-middle px-1.5 font-black ${dense ? "text-xs" : "text-sm"} tabular-nums text-fg/90 sm:px-2`}
                    >
                      {pos}
                    </td>
                  )}

                  {/* Driver */}
                  {(columns.driver || showMobileDriverColumn) && (
                    <td
                      className={`${mobileDriverColumnClass} align-middle p-0`}
                    >
                      <DriverEventHistory
                        cellPad={driverHistoryCellPad}
                        driverNumber={num}
                        drivers={drivers}
                        raceControl={raceControl}
                        pits={pits}
                        pitBattles={pitBattles}
                        stints={stints ?? []}
                        laps={laps}
                        overtakes={overtakes}
                        radios={radios}
                        sessionStartMs={sessionStartMs}
                        sessionTimeMs={sessionTimeMs}
                        lapStartCutoffMs={untimedFromAbs - sessionStartMs}
                        onSelectDriver={onSelectDriver}
                      >
                        <span className="block min-w-0">
                          <span className="flex items-center gap-1 sm:gap-1">
                            <DriverHeadshot
                              driver={driver}
                              accent={color}
                              size={dense ? "xxs" : "xs"}
                            />
                            {/* Team colour bar */}
                            <span
                              className={`w-[2px] ${dense ? "h-3" : "h-4"} shrink-0 rounded-sm`}
                              style={{ background: color }}
                            />
                            {playingRadioDrivers.has(num) ? (
                              <RadioPlayingIndicator
                                driverNumber={num}
                                label={`${driverLabel}: team radio playing`}
                              />
                            ) : (
                              <span
                                className={`min-w-0 truncate font-bold ${dense ? "text-tiny min-[390px]:text-caption" : "text-caption min-[390px]:text-small"} tracking-wider min-[390px]:tracking-wider uppercase ${disabledColor ? "text-fg/50" : "text-fg"}`}
                              >
                                {showFullLastName ? (
                                  <>
                                    <span className="sm:hidden">
                                      {mobileDriverLabel}
                                    </span>
                                    <span className="hidden sm:inline">
                                      {driverLabel}
                                    </span>
                                  </>
                                ) : (
                                  driverLabel
                                )}
                              </span>
                            )}
                          </span>

                          {showTelemetry &&
                            (!dense || showDenseMobileTelemetry) && (
                              <span
                                className={`grid grid-cols-2 gap-x-1.5 gap-y-0.5 font-mono tabular-nums md:hidden ${dense ? "mt-0.5 text-micro leading-3.5" : "mt-1 text-tiny leading-4"}`}
                              >
                                {(independentMobileTelemetry || columns.speed) && (
                                  <span className="inline-flex min-w-0 items-center gap-1 text-blue-fg">
                                    <span className="text-blue-fg/70">
                                      {speedUnitCompact}
                                    </span>
                                    <span className="w-[3ch] text-right">
                                      {speedDisplay}
                                    </span>
                                  </span>
                                )}
                                {(independentMobileTelemetry || columns.rpm) && (
                                  <span className="inline-flex min-w-0 items-center gap-1 text-purple-fg">
                                    <span className="text-purple-fg/70">RPM</span>
                                    <span className="w-[5ch] text-right">
                                      {rpmDisplay}
                                    </span>
                                  </span>
                                )}
                                {(independentMobileTelemetry || columns.gear) && (
                                  <span className="inline-flex min-w-0 items-center gap-1 text-yellow-fg">
                                    <span className="text-yellow-fg/70">G</span>
                                    <span className="w-[3ch] text-right">
                                      {gearDisplay}
                                    </span>
                                  </span>
                                )}
                                {showDrs && (independentMobileTelemetry || columns.drs) && (
                                  <span className="inline-flex min-w-0 items-center gap-1">
                                    {car ? (
                                      <TelemetryDrsBadge
                                        drs={car.drs}
                                        compact
                                      />
                                    ) : (
                                      <span className="text-muted">—</span>
                                    )}
                                  </span>
                                )}
                                {(independentMobileTelemetry || columns.thrBrk) && (
                                  <span className="col-span-2 grid min-w-0 grid-cols-2 gap-x-1.5">
                                    <MobilePedalMeter
                                      label="T"
                                      value={car ? car.throttle : null}
                                      color={TOKEN_HEX.green}
                                      labelClassName="text-green-fg"
                                    />
                                    <MobilePedalMeter
                                      label="B"
                                      value={car ? car.brake : null}
                                      color={TOKEN_HEX.red}
                                      labelClassName="text-red-fg"
                                    />
                                  </span>
                                )}
                              </span>
                            )}
                        </span>
                      </DriverEventHistory>
                    </td>
                  )}

                  {/* Alerts: investigation/penalty markers + driver status */}
                  {(columns.alerts || showMobileAlertsColumn) && (
                    <td
                      className={`${mobileAlertsColumnClass} ${rowCellPad} align-middle ${fullWidthTable ? "px-0 text-center font-black sm:px-0.5" : "px-0 text-center font-black"} ${dense ? "text-micro" : "text-micro min-[390px]:text-tiny"} tabular-nums`}
                    >
                      {(hasInvestigationMarker ||
                        hasPenaltyMarker ||
                        statusContent) && (
                        <span className="inline-flex items-center justify-center gap-1">
                          {hasInvestigationMarker && (
                            <StatusBadgeTooltip
                              label="!"
                              tooltip={investigationTitle}
                              ariaLabel="Under investigation"
                              badgeClassName={`bg-orange text-orange-on font-black uppercase tracking-widest cursor-help ${statusBadgeClass}`}
                              tooltipAccentClassName="bg-orange"
                            />
                          )}
                          {hasPenaltyMarker && (
                            <StatusBadgeTooltip
                              label="!"
                              tooltip={penaltyTitle}
                              ariaLabel="Penalty issued"
                              badgeClassName={`bg-red text-red-on font-black uppercase tracking-widest cursor-help ${statusBadgeClass}`}
                              tooltipAccentClassName="bg-red"
                            />
                          )}
                          {statusContent}
                        </span>
                      )}
                      {!hasInvestigationMarker &&
                        !hasPenaltyMarker &&
                        !statusContent && <span className="text-muted">—</span>}
                    </td>
                  )}

                  {/* Best lap time */}
                  {(columns.bestLap || showMobileBestLapColumn) && (
                    <td
                      className={`${mobileBestLapColumnClass} align-middle p-0 text-right font-mono transition-colors duration-300 ${dense ? "text-tiny min-[390px]:text-caption" : "text-caption min-[390px]:text-small"} tabular-nums ${LAP_TIME_COLOUR[lapTier]} ${timingCellFlashClass(num, "bestLap")}`}
                    >
                      <DriverLapHistory
                        cellPad={historyCellPad}
                        driver={driver}
                        driverNumber={num}
                        mode="best"
                        laps={lapStartIndex}
                        stints={stints ?? []}
                        deletedLaps={deletedLaps}
                        cutoffUtcMs={currentT}
                        lapStartCutoffMs={untimedFromAbs}
                        sessionStartMs={sessionStartMs}
                      >
                        {fmtTime(bestLap?.lap_duration ?? null)}
                      </DriverLapHistory>
                    </td>
                  )}

                  {(columns.lastLap || showMobileLastLapColumn) && (
                    <td
                      className={`${mobileLastLapColumnClass} align-middle p-0 text-right font-mono transition-colors duration-300 ${dense ? "text-tiny min-[390px]:text-caption" : "text-caption min-[390px]:text-small"} tabular-nums ${lastLapDeleted ? "text-muted line-through" : LAP_TIME_COLOUR[lapTimeTier(lastLap?.lap_duration ?? null, sessionBest.lap, bestLap?.lap_duration ?? null)]} ${timingCellFlashClass(num, "lastLap")}`}
                      title={lastLapDeleted ? "Lap time deleted" : undefined}
                    >
                      <DriverLapHistory
                        cellPad={historyCellPad}
                        driver={driver}
                        driverNumber={num}
                        mode="last"
                        laps={lapStartIndex}
                        stints={stints ?? []}
                        deletedLaps={deletedLaps}
                        cutoffUtcMs={currentT}
                        lapStartCutoffMs={untimedFromAbs}
                        sessionStartMs={sessionStartMs}
                      >
                        {fmtTime(lastLap?.lap_duration ?? null)}
                      </DriverLapHistory>
                    </td>
                  )}

                  {/* Gap to leader */}
                  {(columns.gap || showMobileGapColumn) && (
                    <td
                      className={`${mobileGapColumnClass} align-middle p-0 text-right font-mono transition-colors duration-300 ${dense ? "text-tiny min-[390px]:text-caption" : "text-caption min-[390px]:text-small"} tabular-nums text-muted ${timingCellToneClass(num, "gap")}`}
                      style={timingCellToneStyle(num, "gap")}
                    >
                      <DriverGapHistory
                        cellPad={gapHistoryCellPad}
                        enabled={!isTimedSession(sessionName ?? "")}
                        driverNumber={num}
                        drivers={drivers}
                        mode="gap"
                        pits={pits}
                        raceControl={raceControl}
                        sessionStartMs={sessionStartMs}
                        laps={lapStartIndex.get(num)}
                        intervals={intervalIndex.get(num)}
                        positions={positionIndex}
                        cutoffUtcMs={currentT}
                      >
                        {fmtGap(gapValue)}
                      </DriverGapHistory>
                    </td>
                  )}

                  {/* Interval to car ahead */}
                  {((showIntervalColumn && columns.interval) || showMobileIntervalColumn) && (
                    <td
                      className={`${mobileIntervalColumnClass} align-middle p-0 text-right font-mono transition-colors duration-300 ${dense ? "text-tiny min-[390px]:text-caption" : "text-caption min-[390px]:text-small"} tabular-nums text-muted ${timingCellToneClass(num, "interval")}`}
                      style={timingCellToneStyle(num, "interval")}
                    >
                      <DriverGapHistory
                        cellPad={gapHistoryCellPad}
                        enabled={!isTimedSession(sessionName ?? "")}
                        driverNumber={num}
                        drivers={drivers}
                        mode="interval"
                        pits={pits}
                        raceControl={raceControl}
                        sessionStartMs={sessionStartMs}
                        laps={lapStartIndex.get(num)}
                        intervals={intervalIndex.get(num)}
                        positions={positionIndex}
                        cutoffUtcMs={currentT}
                      >
                        {fmtInterval(intervalValue)}
                      </DriverGapHistory>
                    </td>
                  )}

                  {/* Sector bars */}
                  {(columns.s1 || (showMobileSectorsColumns && showMobileS1Column)) && (
                    <td
                      className={`${mobileS1ColumnClass} align-middle p-0`}
                    >
                      <DriverSectorHistory
                        driver={driver}
                        driverNumber={num}
                        sector={1}
                        sectorCellPad={sectorHistoryCellPad}
                        laps={lapStartIndex}
                        stints={stints ?? []}
                        deletedLaps={deletedLaps}
                        cutoffUtcMs={currentT}
                        lapStartCutoffMs={untimedFromAbs}
                        sessionStartMs={sessionStartMs}
                      >
                        <span className="flex flex-col items-center gap-1">
                          <SectorBar
                            tier={t1}
                            segments={lastLap?.segments_sector_1}
                            showMinisectors={showMinisectors}
                            widthClass={sectorBarWidthClass}
                            title={`S1: ${formatTimeSeconds(lastLap?.duration_sector_1 ?? null) ?? "—"}`}
                          />
                          {wideSectors && (
                            <span className="text-tiny font-mono tabular-nums text-muted leading-none">
                              {formatTimeSeconds(lastLap?.duration_sector_1 ?? null) ?? "—"}
                            </span>
                          )}
                        </span>
                      </DriverSectorHistory>
                    </td>
                  )}
                  {(columns.s2 || (showMobileSectorsColumns && showMobileS2Column)) && (
                    <td
                      className={`${mobileS2ColumnClass} align-middle p-0`}
                    >
                      <DriverSectorHistory
                        driver={driver}
                        driverNumber={num}
                        sector={2}
                        sectorCellPad={sectorHistoryCellPad}
                        laps={lapStartIndex}
                        stints={stints ?? []}
                        deletedLaps={deletedLaps}
                        cutoffUtcMs={currentT}
                        lapStartCutoffMs={untimedFromAbs}
                        sessionStartMs={sessionStartMs}
                      >
                        <span className="flex flex-col items-center gap-1">
                          <SectorBar
                            tier={t2}
                            segments={lastLap?.segments_sector_2}
                            showMinisectors={showMinisectors}
                            widthClass={sectorBarWidthClass}
                            title={`S2: ${formatTimeSeconds(lastLap?.duration_sector_2 ?? null) ?? "—"}`}
                          />
                          {wideSectors && (
                            <span className="text-tiny font-mono tabular-nums text-muted leading-none">
                              {formatTimeSeconds(lastLap?.duration_sector_2 ?? null) ?? "—"}
                            </span>
                          )}
                        </span>
                      </DriverSectorHistory>
                    </td>
                  )}
                  {(columns.s3 || (showMobileSectorsColumns && showMobileS3Column)) && (
                    <td
                      className={`${mobileS3ColumnClass} align-middle p-0`}
                    >
                      <DriverSectorHistory
                        driver={driver}
                        driverNumber={num}
                        sector={3}
                        sectorCellPad={sectorHistoryCellPad}
                        laps={lapStartIndex}
                        stints={stints ?? []}
                        deletedLaps={deletedLaps}
                        cutoffUtcMs={currentT}
                        lapStartCutoffMs={untimedFromAbs}
                        sessionStartMs={sessionStartMs}
                      >
                        <span className="flex flex-col items-center gap-1">
                          <SectorBar
                            tier={t3}
                            segments={lastLap?.segments_sector_3}
                            showMinisectors={showMinisectors}
                            widthClass={sectorBarWidthClass}
                            title={`S3: ${formatTimeSeconds(lastLap?.duration_sector_3 ?? null) ?? "—"}`}
                          />
                          {wideSectors && (
                            <span className="text-tiny font-mono tabular-nums text-muted leading-none">
                              {formatTimeSeconds(lastLap?.duration_sector_3 ?? null) ?? "—"}
                            </span>
                          )}
                        </span>
                      </DriverSectorHistory>
                    </td>
                  )}

                  {/* Position gain/loss from start */}
                  {(columns.posDelta || showMobilePosDeltaColumn) && (
                    <td
                      className={`${mobilePosDeltaColumnClass} align-middle p-0 text-left font-black ${dense ? "text-small" : "text-xs min-[390px]:text-sm"} tabular-nums`}
                      title={
                        startPos !== null
                          ? `Started P${startPos}`
                          : "Starting position unavailable"
                      }
                    >
                      <DriverPositionHistory
                        cellPad={historyCellPad}
                        enabled={!isTimedSession(sessionName ?? "")}
                        driverNumber={num}
                        drivers={drivers}
                        laps={lapStartIndex.get(num)}
                        positions={positionIndex.get(num)}
                        gridPosition={gridMap.get(num) ?? null}
                        pits={pits}
                        overtakes={overtakes}
                        cutoffUtcMs={currentT}
                        sessionStartMs={sessionStartMs}
                      >
                        {gainedContent}
                      </DriverPositionHistory>
                    </td>
                  )}

                  {/* Tyre: starting compound → current compound + age */}
                  {(columns.tyre || showMobileTyreColumn) && (
                    <td
                      className={`${mobileTyreColumnClass} align-middle p-0`}
                    >
                      <DriverPitHistory
                        cellPad={historyCellPad}
                        driver={driver}
                        drivers={drivers}
                        pitBattles={pitBattles}
                        driverNumber={num}
                        pits={pits}
                        stints={stints ?? []}
                        sessionTimeMs={sessionTimeMs}
                        sessionStartMs={sessionStartMs}
                        label="Tyres"
                      >
                        <TyreBadge
                          stints={stints ?? []}
                          driverNumber={num}
                          currentLap={currentLap}
                          startCompound={
                            wideSectors
                              ? (startCompoundMap.get(num) ?? null)
                              : null
                          }
                        />
                      </DriverPitHistory>
                    </td>
                  )}

                  {/* Pit stops completed up to current playhead */}
                  {(columns.pit || showMobilePitCountColumn) && (
                    <td
                      className={`${mobilePitCountColumnClass} align-middle p-0 text-center font-mono ${dense ? "text-caption" : "text-small min-[390px]:text-compact"} tabular-nums text-muted`}
                    >
                      <DriverPitHistory
                        cellPad={historyCellPad}
                        driver={driver}
                        drivers={drivers}
                        pitBattles={pitBattles}
                        driverNumber={num}
                        pits={pits}
                        stints={stints ?? []}
                        sessionTimeMs={sessionTimeMs}
                        sessionStartMs={sessionStartMs}
                        label="Pit count"
                      >
                        {pitCountMap.get(num) ?? 0}
                      </DriverPitHistory>
                    </td>
                  )}

                  {/* Current lap */}
                  {(columns.currentLap || showMobileCurrentLapColumn) && (
                    <td
                      className={`${mobileCurrentLapColumnClass} ${rowCellPad} align-middle px-2 text-center font-mono ${dense ? "text-caption" : "text-small"} tabular-nums text-muted`}
                    >
                      {currentLap !== null && totalLapCount !== null
                        ? `${Math.min(currentLap, totalLapCount)}/${totalLapCount}`
                        : (currentLap ?? "—")}
                    </td>
                  )}

                  {/* Live car telemetry — combined single column */}
                  {showTelemetry && combinedTelemetryColumn && (
                    <td
                      className={`${rowCellPad} align-middle px-2 hidden md:table-cell ${combinedTelemetryWidthClass}`}
                    >
                      {car ? (
                        <CombinedTelemetry
                          car={car}
                          speed={speedDisplay}
                          speedUnit={speedUnitCompact}
                          showDrs={showCombinedDrs}
                        />
                      ) : (
                        <span className="block text-center text-muted">—</span>
                      )}
                    </td>
                  )}
                  {/* Live car telemetry — separate columns */}
                  {showTelemetry && !combinedTelemetryColumn && (
                    <>
                      {/* Speed */}
                      {columns.speed && (
                        <td
                          className={`${speedColumnClass} ${rowCellPad} align-middle ${telemetryPadClass} text-right font-mono text-compact font-bold tabular-nums leading-none ${car && isSpeedAlert(car.speed) ? "text-red" : "text-fg"}`}
                        >
                          {car && speedValue !== null ? (
                            <span className="flex flex-col gap-[3px]">
                              {speedValue}
                              <MeterBar
                                pct={
                                  (car.speed / TELEMETRY_SPEED_BAR_MAX_KMH) *
                                  100
                                }
                                alert={isSpeedAlert(car.speed)}
                              />
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      )}
                      {/* Gear */}
                      {columns.gear && (
                        <td
                          className={`${gearColumnClass} ${rowCellPad} align-middle ${telemetryCenterPadClass} text-center`}
                        >
                          {car ? (
                            <span className="inline-flex">
                              <TelemetryGear gear={car.n_gear} />
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      )}
                      {/* RPM */}
                      {columns.rpm && (
                        <td
                          className={`${rpmColumnClass} ${rowCellPad} align-middle ${telemetryPadClass} text-right font-mono text-caption tabular-nums leading-none text-fg/80`}
                        >
                          {car ? (
                            <span className="inline-flex">
                              <TelemetryShiftLights
                                rpm={car.rpm}
                                compact
                                showLabel={false}
                              />
                            </span>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      )}
                      {/* Throttle / brake mini bars */}
                      {columns.thrBrk && (
                        <td
                          className={`${pedalColumnClass} ${rowCellPad} align-middle ${telemetryCenterPadClass} text-center`}
                        >
                          {car ? (
                            <span className="inline-flex">
                              <TelemetryPedals
                                throttle={car.throttle}
                                brake={car.brake}
                                compact
                              />
                            </span>
                          ) : (
                            <span className="block text-center text-muted">
                              —
                            </span>
                          )}
                        </td>
                      )}
                      {/* DRS */}
                      {showDrs && columns.drs && (
                        <td
                          className={`${drsColumnClass} ${rowCellPad} align-middle ${telemetryCenterPadClass} text-center`}
                        >
                          {car ? (
                            <TelemetryDrsBadge drs={car.drs} compact />
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      )}
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default memo(LiveTiming);
