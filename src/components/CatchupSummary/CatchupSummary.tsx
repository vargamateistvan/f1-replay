import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { CatchupSummary as CatchupSummaryData } from "@/hooks/useCatchupSummary";
import type { Driver } from "@/api/types";
import type { ToastEvent, ToastKind } from "@/timeline/events";
import {
  CATCHUP_REPLAY_LEAD_MS,
  TOAST_KIND_CHIP_META,
  TOAST_KIND_ORDER,
} from "@/constants";
import { useSettings } from "@/stores/settings";
import { DialogHeader } from "@/components/DialogHeader";
import { CommentaryChipFilters } from "@/components/CommentaryPanels/CommentaryChipFilters";
import { CommentaryLapGroupedList } from "@/components/CommentaryPanels/CommentaryLapGroupedList";
import {
  groupToastEventsByLap,
  ToastEventCommentaryRow,
  toastEventLapNumber,
} from "@/components/CommentaryPanels/ToastEventRow";
import { formatSessionElapsedTime } from "@/components/CommentaryPanels/commentaryList";
import { buttonClass } from "@/components/Button/buttonClass";

interface Props {
  summary: CatchupSummaryData;
  drivers: Driver[];
  onDismiss: () => void;
  /** Seek the playhead (session ms). Without it, timestamps are plain text. */
  onJumpToSessionTime?: (sessionTimeMs: number) => void;
}

function fmtDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  return `${m} min`;
}

/** "Lap 12–18", "Lap 12", or null when no skipped event carries a lap. */
function lapRangeLabel(events: ToastEvent[]): string | null {
  const laps = events.map(toastEventLapNumber).filter((l): l is number => l !== null);
  if (laps.length === 0) return null;
  const lo = Math.min(...laps);
  const hi = Math.max(...laps);
  return lo === hi ? `Lap ${lo}` : `Lap ${lo}–${hi}`;
}

export function CatchupSummary({
  summary,
  drivers,
  onDismiss,
  onJumpToSessionTime,
}: Props) {
  const defaultFilters = useSettings((s) => s.catchupSummaryDefaultFilters);
  const driverMap = useMemo(
    () => new Map(drivers.map((d) => [d.driver_number, d])),
    [drivers],
  );
  const duration = summary.toMs - summary.fromMs;
  const lapRange = lapRangeLabel(summary.events);

  const counts: Partial<Record<ToastKind, number>> = {};
  for (const ev of summary.events) {
    counts[ev.kind] = (counts[ev.kind] ?? 0) + 1;
  }
  const presentKinds = TOAST_KIND_ORDER.filter((k) => (counts[k] ?? 0) > 0);

  const [activeKinds, setActiveKinds] = useState<Set<ToastKind>>(
    () =>
      new Set(
        (defaultFilters.length > 0
          ? defaultFilters
          : presentKinds) as ToastKind[],
      ),
  );
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const titleId = useId();

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onDismiss();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDismiss]);

  function toggleRadio(url: string) {
    setPlayingUrl((prev) => (prev === url ? null : url));
  }

  function toggleKind(kind: ToastKind) {
    setActiveKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        if (next.size === 1) return prev;
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
  }

  const jump = onJumpToSessionTime
    ? (ms: number) => {
        setPlayingUrl(null);
        onJumpToSessionTime(Math.max(0, ms - CATCHUP_REPLAY_LEAD_MS));
        onDismiss();
      }
    : undefined;

  const jumpName = jump
    ? (ms: number) => `Replay from ${formatSessionElapsedTime(Math.max(0, ms))}`
    : undefined;

  const visibleEvents = summary.events.filter((ev) => activeKinds.has(ev.kind));
  const lapGroups = groupToastEventsByLap(visibleEvents);
  const filterItems = presentKinds.map((kind) => ({
    key: kind,
    label: TOAST_KIND_CHIP_META[kind].mkChipLabel(counts[kind]!),
    tone: TOAST_KIND_CHIP_META[kind].chipTone,
  }));

  const dialog = (
    <div
      className="fixed inset-0 z-modal flex items-center justify-center bg-black/70 px-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
      data-testid="catchup-backdrop"
    >
      <div
        className="flex max-h-[75dvh] w-[min(420px,92vw)] flex-col overflow-hidden border border-panel bg-surface shadow-2xl sm:w-[min(720px,92vw)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <DialogHeader
          eyebrow="Catch-up"
          meta={`${lapRange ? `${lapRange} · ` : ""}${fmtDuration(duration)}`}
          title="While you were away"
          titleId={titleId}
          subtitle={`${summary.events.length} event${summary.events.length === 1 ? "" : "s"} skipped`}
          closeLabel="Dismiss"
          onClose={onDismiss}
        />

        <div className="min-h-0 overflow-y-auto">
          {summary.notice && (
            <p role="status" className="border-b border-panel px-4 py-3 text-body text-yellow-fg sm:px-5">
              {summary.notice}
            </p>
          )}
          {filterItems.length > 0 && (
            <CommentaryChipFilters
              ariaLabel="Filter skipped events"
              items={filterItems}
              active={activeKinds}
              onToggle={toggleKind}
              className="border-b border-panel px-4 py-3 sm:px-5"
            />
          )}

          {visibleEvents.length > 0 ? (
            <CommentaryLapGroupedList
              groups={lapGroups}
              className="space-y-2 p-2"
              renderEvent={(ev) => (
                <ToastEventCommentaryRow
                  key={ev.id}
                  event={ev}
                  driverMap={driverMap}
                  playingUrl={playingUrl}
                  onToggleRadio={toggleRadio}
                  onJump={jump}
                  jumpName={jump ? jumpName?.(ev.ms) : undefined}
                />
              )}
            />
          ) : (
            <p className="px-4 py-4 text-center font-mono text-caption uppercase tracking-caps text-muted">
              No events match the selected filters
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-panel px-4 py-3 sm:px-5">
          <span className="font-mono text-tiny uppercase tracking-caps text-muted">
            {jump ? "Tap › to replay from there" : "Default filters: Settings → Playback"}
          </span>
          <button
            type="button"
            onClick={onDismiss}
            className={buttonClass("primary")}
          >
            Continue watching
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document === "undefined"
    ? dialog
    : createPortal(dialog, document.body);
}