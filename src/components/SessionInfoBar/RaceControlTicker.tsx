import { Fragment, useEffect, useId, useRef, useState, type FocusEvent } from "react";
import { RotateCcw } from "lucide-react";
import type { Driver } from "@/api/types";
import {
  RACE_CONTROL_FILTER_GROUPS,
  RC_TICKER_FRESH_MS,
  TIMING_HISTORY_OPEN_DELAY_MS,
} from "@/constants";
import type { NormalizedRaceControlEvent } from "@/timeline/raceControl";
import {
  COMMENTARY_BADGE_CLASS,
  COMMENTARY_EMPTY_CLASS,
  COMMENTARY_GROUP_HEADER_CLASS,
  commentaryGroupLabel,
} from "@/components/CommentaryPanels/commentaryList";
import { CommentaryRow } from "@/components/CommentaryPanels/CommentaryRow";
import {
  raceControlEventAccent,
  raceControlEventBadge,
} from "@/components/RaceControl/eventStyle";
import { TOKEN_HEX } from "@/designTokens";
import { useSettings } from "@/stores/settings";
import { useTimingHistory } from "@/stores/timingHistory";
import { CommentaryChipFilters } from "@/components/CommentaryPanels/CommentaryChipFilters";
import { TimingHistoryPanelHeader } from "@/components/LiveTiming/TimingHistoryPanelHeader";
import { jumpToSessionTime } from "@/components/LiveTiming/timingHistoryJump";

interface Props {
  event: NormalizedRaceControlEvent;
  recentEvents: NormalizedRaceControlEvent[];
  drivers: Driver[];
  /** Other messages issued at the same instant (shown as "+N"). */
  sameTimeCount?: number;
  driver?: Driver;
  sessionTimeMs: number;
  onJumpToSessionTime?: (sessionTimeMs: number) => void;
  className?: string;
}

function fmtAge(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  if (s < 1) return "now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

/** Latest race control message, styled like the commentary feed; re-animates on each new message. */
export function RaceControlTicker({
  event,
  recentEvents,
  drivers,
  sameTimeCount = 0,
  driver,
  sessionTimeMs,
  onJumpToSessionTime,
  className: extraClassName = "",
}: Readonly<Props>) {
  const historyEnabled = useSettings(
    (s) => s.timingHoverDialogsEnabled && s.timingRaceControlHistoryEnabled,
  );
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const panelId = useId();
  const openTimer = useRef<ReturnType<typeof setTimeout>>();
  const activeId = useTimingHistory((state) => state.activeId);
  const pinned = useTimingHistory((state) => state.pinnedId === panelId);
  const isOpen = historyEnabled && activeId === panelId;

  function cancelOpen() {
    clearTimeout(openTimer.current);
  }

  useEffect(() => {
    if (!historyEnabled) useTimingHistory.getState().close(panelId);
    return () => {
      cancelOpen();
      useTimingHistory.getState().close(panelId);
    };
  }, [historyEnabled, panelId]);

  useEffect(() => {
    if (activeId !== null && activeId !== panelId) cancelOpen();
  }, [activeId, panelId]);

  const badge = raceControlEventBadge(event);
  const accent = raceControlEventAccent(event, driver?.team_colour);
  const ageMs = sessionTimeMs - event.ms;
  const isFresh = ageMs < RC_TICKER_FRESH_MS;
  const pulseColour =
    accent?.backgroundColor ?? badge.style?.backgroundColor ?? TOKEN_HEX.f1red;

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
      setIsFocused(false);
      if (!isHovered) useTimingHistory.getState().dismiss(panelId);
    }
  }

  function openPanelFromHover() {
    setIsHovered(true);
    if (!historyEnabled) return;
    cancelOpen();
    openTimer.current = setTimeout(
      () => useTimingHistory.getState().show(panelId),
      TIMING_HISTORY_OPEN_DELAY_MS,
    );
  }

  function openPanelFromFocus() {
    setIsFocused(true);
    if (historyEnabled) useTimingHistory.getState().show(panelId);
  }

  function closePanel() {
    setIsHovered(false);
    setIsFocused(false);
    useTimingHistory.getState().close(panelId);
  }

  const content = (
    <Fragment key={event.id}>
      {accent && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[4px]"
          style={accent}
        />
      )}
      {accent && isFresh && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 motion-safe:animate-rc-ticker-flash"
          style={accent}
        />
      )}
      <span className="flex shrink-0 items-center gap-1.5 text-muted">
        <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
          {isFresh && (
            <span
              className="absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping"
              style={{ backgroundColor: pulseColour }}
            />
          )}
          <span
            className="relative inline-flex h-1.5 w-1.5 rounded-full transition-colors"
            style={{
              backgroundColor: isFresh ? pulseColour : "rgb(var(--color-muted))",
            }}
          />
        </span>
        <span className="hidden xl:inline">Race Control</span>
      </span>
      <span
        className={`flex min-w-0 flex-1 items-center gap-2 ${
          isFresh ? "motion-safe:animate-rc-ticker-in" : ""
        }`}
      >
        {event.lapNumber !== null && (
          <span className="shrink-0 text-muted">L{event.lapNumber}</span>
        )}
        <span
          className={`${COMMENTARY_BADGE_CLASS} ${badge.className}`}
          style={badge.style}
        >
          {badge.label}
        </span>
        <span
          className={`truncate font-medium normal-case tracking-normal transition-colors ${
            isFresh ? "text-fg/90" : "text-fg/60"
          }`}
        >
          {event.description}
        </span>
        {sameTimeCount > 0 && (
          <span
            className="shrink-0 rounded-sm bg-fg/10 px-1 py-0.5 leading-none text-muted"
            title={`${sameTimeCount} more message${sameTimeCount === 1 ? "" : "s"} at this time`}
          >
            +{sameTimeCount}
          </span>
        )}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-1 font-mono normal-case tracking-normal tabular-nums text-muted">
        {fmtAge(ageMs)}
        {onJumpToSessionTime && (
          <RotateCcw
            aria-hidden="true"
            className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        )}
      </span>
    </Fragment>
  );

  const className = `group relative flex w-full min-w-0 items-center gap-2 overflow-hidden border-t border-panel py-2 pl-4 pr-3 sm:border-t-0 ${extraClassName}`;

  return (
    <div
      className="relative flex w-full min-w-0 flex-1"
      onMouseEnter={openPanelFromHover}
      onMouseLeave={() => {
        cancelOpen();
        setIsHovered(false);
        if (!isFocused) useTimingHistory.getState().dismiss(panelId);
      }}
      onFocusCapture={openPanelFromFocus}
      onBlurCapture={handleBlur}
    >
      {onJumpToSessionTime || historyEnabled ? (
        <button
          type="button"
          onClick={() => {
            if (historyEnabled) useTimingHistory.getState().show(panelId, true);
            onJumpToSessionTime?.(event.ms);
          }}
          className={`${className} text-left uppercase transition-colors hover:bg-fg/[0.04] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-f1red`}
          title={onJumpToSessionTime ? `${event.description} — click to replay from here` : event.description}
          aria-label={onJumpToSessionTime
            ? `Replay from race control message: ${event.description}`
            : "Show recent race control messages"}
          aria-haspopup={historyEnabled ? "dialog" : undefined}
          aria-expanded={historyEnabled ? isOpen : undefined}
          aria-controls={isOpen ? panelId : undefined}
        >
          {content}
        </button>
      ) : (
        <div className={className} title={event.description}>
          {content}
        </div>
      )}
      {isOpen && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Recent race control messages"
          className="absolute right-0 top-full z-popover w-[min(560px,92vw)] overflow-hidden rounded-sm border border-panel bg-surface shadow-2xl"
        >
          <TimingHistoryPanelHeader
            title="Race Control"
            meta={`${recentEvents.length} messages`}
            pinned={pinned}
            pinnedBeforeMeta
            closeLabel="Close recent messages"
            onClose={closePanel}
          />
          <RaceControlHistory
            recentEvents={recentEvents}
            drivers={drivers}
            onJump={onJumpToSessionTime ?? jumpToSessionTime}
          />
        </div>
      )}
    </div>
  );
}

function RaceControlHistory({
  recentEvents,
  drivers,
  onJump,
}: Pick<Props, "recentEvents" | "drivers"> & { onJump: (ms: number) => void }) {
  const [activeGroups, setActiveGroups] = useState(
    () => new Set(RACE_CONTROL_FILTER_GROUPS.map((group) => group.key)),
  );
  const groups = RACE_CONTROL_FILTER_GROUPS.map((group) => ({
    ...group,
    count: recentEvents.filter((event) => group.kinds.includes(event.kind)).length,
  })).filter((group) => group.count > 0);
  const kinds = new Set(
    groups.filter((group) => activeGroups.has(group.key)).flatMap((group) => group.kinds),
  );
  const visibleEvents = recentEvents.filter((event) => kinds.has(event.kind));

  function toggleGroup(key: string) {
    setActiveGroups((previous) => {
      const next = new Set(previous);
      if (next.has(key)) {
        if (groups.filter((group) => next.has(group.key)).length === 1) return previous;
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  return (
    <div className="flex max-h-[min(24rem,60dvh)] flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-panel px-2 py-2">
        <CommentaryChipFilters
          ariaLabel="Filter race control messages"
          items={groups.map((group) => ({
            key: group.key,
            label: `${group.label} (${group.count})`,
            tone: group.tone,
          }))}
          active={activeGroups}
          onToggle={toggleGroup}
        />
        <p className="font-mono text-tiny normal-case tracking-normal text-muted">
          {visibleEvents.length} of {recentEvents.length} messages
        </p>
      </div>
      <div className="min-h-0 divide-y divide-panel overflow-y-auto overscroll-contain">
        {visibleEvents.length === 0 && (
          <p className={COMMENTARY_EMPTY_CLASS}>No messages match the selected filters</p>
        )}
        {visibleEvents.map((recentEvent, index) => {
          const recentBadge = raceControlEventBadge(recentEvent);
          const eventDriver = drivers.find(
            (candidate) => candidate.driver_number === recentEvent.driverNumber,
          );
          const recentAccent = raceControlEventAccent(recentEvent, eventDriver?.team_colour);
          const startsLap = index === 0 ||
            (visibleEvents[index - 1].lapNumber ?? null) !== (recentEvent.lapNumber ?? null);
          return (
            <Fragment key={recentEvent.id}>
              {startsLap && (
                <div className={COMMENTARY_GROUP_HEADER_CLASS}>
                  {commentaryGroupLabel(undefined, recentEvent.lapNumber ?? null)}
                </div>
              )}
              <CommentaryRow
                compact
                ms={recentEvent.ms}
                badge={recentBadge}
                accent={recentAccent}
                titleLines={2}
                className={`normal-case tracking-normal ${recentEvent.kind === "penalty" ? "bg-red/[0.08] hover:bg-red/[0.12]" : ""}`}
                title={recentEvent.description}
                jumpLabel={recentEvent.description}
                onJump={onJump}
              />
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
