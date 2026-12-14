import { useMemo, useState, type ReactNode } from "react";
import type { Driver, Lap, Overtake, Pit, RaceControl, Stint, TeamRadio } from "@/api/types";
import { CommentaryDriver, CommentaryRow } from "@/components/CommentaryPanels/CommentaryRow";
import { COMMENTARY_EMPTY_CLASS } from "@/components/CommentaryPanels/commentaryList";
import { raceControlEventAccent, raceControlEventBadge } from "@/components/RaceControl/eventStyle";
import { PitBattleLine, PitFeed } from "@/components/Pits/PitFeed";
import { RadioPlayback } from "@/components/RadioAudio";
import { CommentaryChipFilters } from "@/components/CommentaryPanels/CommentaryChipFilters";
import { CommentaryLapGroupedList } from "@/components/CommentaryPanels/CommentaryLapGroupedList";
import { useSettings } from "@/stores/settings";
import { DRIVER_HISTORY_EVENT_FILTERS, type TimingHistoryCellPad } from "@/constants";
import { buildDriverEvents, type DriverEvent } from "@/utils/driverEvents";
import { buildLapLookup, lapNumberAtMs } from "@/utils/lapLookup";
import { teamColor } from "@/utils/color";
import { formatTimeSeconds } from "@/utils/time";
import { toSafeExternalUrl } from "@/utils/url";
import type { PitBattle } from "@/utils/undercut";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { useRadioPlayback } from "@/stores/radioPlayback";
import { jumpToSessionTime } from "./timingHistoryJump";

interface Props {
  driverNumber: number;
  drivers: Driver[];
  raceControl: RaceControl[];
  pits: Pit[];
  pitBattles?: PitBattle[];
  stints: Stint[];
  laps: Lap[];
  overtakes: Overtake[];
  radios: TeamRadio[];
  sessionStartMs: number;
  sessionTimeMs: number;
  lapStartCutoffMs?: number;
  onSelectDriver?: (driverNumber: number) => void;
  cellPad?: TimingHistoryCellPad;
  children: ReactNode;
}

export function DriverEventHistory(props: Props) {
  const enabled = useSettings((s) => s.timingDriverHistoryEnabled);
  const driver = props.drivers.find((entry) => entry.driver_number === props.driverNumber);
  const identity = driver?.name_acronym ?? String(props.driverNumber);
  return (
    <TimingHistoryPopover
      enabled={enabled}
      alignStart
      cellPad={props.cellPad}
      title="Driver events"
      identity={identity}
      driver={driver}
      triggerLabel={`Driver ${identity}: show events`}
      dialogLabel={`Events for ${identity}`}
      closeLabel="Close driver events"
      onActivate={() => props.onSelectDriver?.(props.driverNumber)}
      content={<DriverEvents {...props} />}
    >
      {props.children}
    </TimingHistoryPopover>
  );
}

function DriverEvents({
  driverNumber, drivers, raceControl, pits, pitBattles, stints, laps, overtakes,
  radios, sessionStartMs, sessionTimeMs, lapStartCutoffMs,
}: Props) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [failedRadio, setFailedRadio] = useState<string | null>(null);
  const defaultFilters = useSettings((s) => s.timingDriverHistoryDefaultFilters);
  const [activeKinds, setActiveKinds] = useState(
    () => new Set<DriverEvent["kind"]>(defaultFilters),
  );
  const events = useMemo(() => buildDriverEvents({
    driverNumber, raceControl, pits, overtakes, radios, laps, pitBattles, sessionStartMs, sessionTimeMs, lapStartCutoffMs,
  }), [driverNumber, raceControl, pits, overtakes, radios, laps, pitBattles, sessionStartMs, sessionTimeMs, lapStartCutoffMs]);
  const counts: Partial<Record<DriverEvent["kind"], number>> = {};
  for (const event of events) {
    const kind = event.kind === "pit_battle" ? "pit" : event.kind;
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  const presentFilters = DRIVER_HISTORY_EVENT_FILTERS.filter((filter) => counts[filter.kind]);
  const visibleEvents = useMemo(
    () => events.filter((event) => activeKinds.has(event.kind === "pit_battle" ? "pit" : event.kind)),
    [events, activeKinds],
  );
  const driverMap = useMemo(() => new Map(drivers.map((entry) => [entry.driver_number, entry])), [drivers]);
  const lapGroups = useMemo(() => {
    const lookup = buildLapLookup(
      laps.filter((lap) => lap.driver_number === driverNumber),
      sessionStartMs,
    );
    const groups: { lapNumber: number | null; events: DriverEvent[] }[] = [];
    for (const event of visibleEvents) {
      let lapNumber: number | null;
      switch (event.kind) {
        case "pit":
        case "lap":
          lapNumber = event.entry.lap_number;
          break;
        case "pit_battle":
          lapNumber = event.entry.firstStopLap;
          break;
        case "race_control":
          lapNumber = event.entry.lapNumber ?? lapNumberAtMs(lookup, event.ms);
          break;
        default:
          lapNumber = lapNumberAtMs(lookup, event.ms);
      }
      const current = groups.at(-1);
      if (current && current.lapNumber === lapNumber) {
        current.events.push(event);
      } else {
        groups.push({ lapNumber, events: [event] });
      }
    }
    return groups;
  }, [visibleEvents, laps, driverNumber, sessionStartMs]);
  const color = teamColor(driverMap.get(driverNumber)?.team_colour);
  if (!events.length) return <p className={COMMENTARY_EMPTY_CLASS}>No driver events yet</p>;

  function toggleKind(kind: DriverEvent["kind"]) {
    if (
      activeKinds.has(kind) &&
      presentFilters.filter((filter) => activeKinds.has(filter.kind)).length === 1
    ) return;
    const turningOffRadio = kind === "radio" && activeKinds.has("radio");
    setActiveKinds((previous) => {
      const next = new Set(previous);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
    if (turningOffRadio) {
      if (playing) useRadioPlayback.getState().end(playing);
      setPlaying(null);
    }
  }

  function renderEvent(event: DriverEvent) {
        switch (event.kind) {
          case "race_control": {
            const driver = driverMap.get(event.entry.driverNumber ?? driverNumber);
            return (
              <CommentaryRow
                key={event.id} compact ms={event.ms}
                badge={raceControlEventBadge(event.entry)}
                accent={raceControlEventAccent(event.entry, driver?.team_colour)}
                titleLines="all"
                title={event.entry.description}
                jumpLabel={event.entry.description}
                onJump={jumpToSessionTime}
                className={event.entry.kind === "penalty" ? "bg-red/[0.08]" : ""}
              />
            );
          }
          case "pit":
            return (
              <PitFeed
                key={event.id} compact showLapHeaders={false} embedded
                entries={[event.entry]} pitBattles={pitBattles}
                stints={stints} drivers={drivers} sessionStartMs={sessionStartMs}
                sessionTimeMs={sessionTimeMs}
                onJump={jumpToSessionTime}
              />
            );
          case "pit_battle":
            return (
              <CommentaryRow
                key={event.id} compact ms={event.ms} accent={color}
                badge={{ label: "Pits", className: "bg-teal text-teal-on" }}
                title={event.entry.kind === "undercut" ? "Undercut battle" : "Overcut battle"}
                meta={`Lap ${event.entry.firstStopLap}`}
                jumpLabel={`${event.entry.kind} battle`}
                onJump={jumpToSessionTime}
              >
                <PitBattleLine battle={event.entry} driverByNumber={driverMap} />
              </CommentaryRow>
            );
          case "overtake": {
            const gained = event.entry.overtaking_driver_number === driverNumber;
            const rivalNumber = gained ? event.entry.overtaken_driver_number : event.entry.overtaking_driver_number;
            return (
              <CommentaryRow
                key={event.id} compact ms={event.ms} accent={color}
                badge={{ label: gained ? "Pass" : "Passed", className: gained ? "bg-green text-green-on" : "bg-yellow text-yellow-on" }}
                title={<>{gained ? "Overtook " : "Passed by "}<CommentaryDriver driver={driverMap.get(rivalNumber)} driverNumber={rivalNumber} /></>}
                meta={event.entry.position !== null ? `P${event.entry.position}` : undefined}
                jumpLabel={gained ? "overtake" : "passed"}
                onJump={jumpToSessionTime}
              />
            );
          }
          case "lap":
            return (
              <CommentaryRow
                key={event.id} compact ms={event.ms} accent={color}
                badge={{ label: event.fastest ? "Fastest" : "PB", className: event.fastest ? "bg-purple text-purple-on" : "bg-green text-green-on" }}
                title={event.fastest ? "Session fastest lap" : "Personal best lap"}
                meta={formatLapTime(event.lapTime)}
                jumpLabel={event.fastest ? "session fastest lap" : "personal best lap"}
                onJump={jumpToSessionTime}
              />
            );
          case "radio": {
            const url = toSafeExternalUrl(event.entry.recording_url);
            const isPlaying = playing === event.id;
            return (
              <CommentaryRow
                key={event.id} compact ms={event.ms} accent={color}
                badge={{ label: "Radio", className: "bg-blue text-blue-on" }}
                title="Team radio"
                meta={!url || failedRadio === event.id ? "Recording unavailable" : undefined}
                actions={
                  <RadioPlayback
                    src={url}
                    playing={isPlaying}
                    driverNumber={driverNumber}
                    playbackId={event.id}
                    ariaLabel={`${isPlaying ? "Stop" : "Play"} team radio at ${event.entry.date}`}
                    onToggle={() => {
                      setFailedRadio(null);
                      setPlaying(isPlaying ? null : event.id);
                    }}
                    onEnded={() => setPlaying(null)}
                    onError={() => {
                      setFailedRadio(event.id);
                      setPlaying(null);
                    }}
                  />
                }
                jumpLabel="team radio"
                onJump={jumpToSessionTime}
              />
            );
          }

        }
  }

  return (
    <div className="space-y-2 px-2 pb-2 normal-case tracking-normal">
      <CommentaryChipFilters
        ariaLabel="Filter driver events"
        items={presentFilters.map((filter) => ({
          key: filter.kind,
          label: `${filter.label} (${counts[filter.kind]})`,
          tone: filter.tone,
        }))}
        active={activeKinds}
        onToggle={toggleKind}
        className="border-b border-panel pb-2"
      />
      {visibleEvents.length === 0 && (
        <p className={COMMENTARY_EMPTY_CLASS}>No events match the selected filters</p>
      )}
      <CommentaryLapGroupedList
        groups={lapGroups}
        renderEvent={(event) => renderEvent(event)}
      />
    </div>
  );
}

function formatLapTime(seconds: number): string {
  return formatTimeSeconds(seconds) ?? "—";
}
