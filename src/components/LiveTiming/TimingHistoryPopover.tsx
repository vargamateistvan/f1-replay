import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { Driver } from "@/api/types";
import { buttonClass } from "@/components/Button/buttonClass";
import { DriverHeadshot } from "@/components/DriverHeadshot/DriverHeadshot";
import { teamColor } from "@/utils/color";
import { useTimingHistory } from "@/stores/timingHistory";
import { useSettings } from "@/stores/settings";
import {
  TIMING_HISTORY_CELL_PAD,
  TIMING_HISTORY_CLOSE_DELAY_MS,
  TIMING_HISTORY_OPEN_DELAY_MS,
  TIMING_HISTORY_VIEWPORT_PAD,
  type TimingHistoryCellPad,
} from "@/constants";
import { TimingHistoryPanelHeader } from "./TimingHistoryPanelHeader";

export function TimingHistoryPopover({
  enabled: dialogEnabled,
  title,
  identity,
  driver,
  triggerLabel,
  dialogLabel,
  closeLabel,
  onActivate,
  content,
  alignStart = false,
  alignEnd = false,
  chartToggle = false,
  cellPad = "default",
  children,
}: {
  enabled: boolean;
  title: string;
  identity: string;
  driver?: Driver;
  triggerLabel: string;
  dialogLabel: string;
  closeLabel: string;
  onActivate?: () => void;
  content: ReactNode;
  alignStart?: boolean;
  alignEnd?: boolean;
  /** Driver-row control that shows or hides this dialog's charts. */
  chartToggle?: boolean;
  /** Cell interior padding when the `<td>` uses `p-0`. */
  cellPad?: TimingHistoryCellPad;
  children: ReactNode;
}) {
  const masterEnabled = useSettings((state) => state.timingHoverDialogsEnabled);
  const chartsVisible = useSettings((state) => state.timingHistoryChartsVisible);
  const enabled = masterEnabled && dialogEnabled;
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const anchorRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout>>();
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const panelId = useId();
  const activeId = useTimingHistory((state) => state.activeId);
  const pinned = useTimingHistory((state) => state.pinnedId === panelId);
  const open = enabled && activeId === panelId;

  function cancelOpen() {
    clearTimeout(openTimer.current);
  }

  function cancelClose() {
    clearTimeout(closeTimer.current);
  }

  function showNow() {
    cancelOpen();
    cancelClose();
    useTimingHistory.getState().show(panelId);
  }

  function scheduleShow() {
    cancelOpen();
    openTimer.current = setTimeout(
      () => useTimingHistory.getState().show(panelId),
      TIMING_HISTORY_OPEN_DELAY_MS,
    );
  }

  function scheduleClose() {
    cancelOpen();
    cancelClose();
    closeTimer.current = setTimeout(
      () => useTimingHistory.getState().dismiss(panelId),
      TIMING_HISTORY_CLOSE_DELAY_MS,
    );
  }

  useEffect(() => {
    if (!enabled) useTimingHistory.getState().close(panelId);
    return () => {
      cancelOpen();
      cancelClose();
      useTimingHistory.getState().close(panelId);
    };
  }, [enabled, panelId]);

  useEffect(() => {
    if (activeId !== null && activeId !== panelId) cancelOpen();
  }, [activeId, panelId]);

  useLayoutEffect(() => {
    if (!open) return;
    function updatePosition() {
      const anchor = anchorRef.current;
      const panel = panelRef.current;
      if (!anchor || !panel) return;
      const rect = anchor.getBoundingClientRect();
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const pad = TIMING_HISTORY_VIEWPORT_PAD;
      const top = rect.bottom + height <= window.innerHeight - pad
        ? rect.bottom
        : Math.max(pad, rect.top - height);
      setPosition({
        top,
        left: Math.max(pad, Math.min(rect.right - width, window.innerWidth - width - pad)),
      });
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, content, chartsVisible]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        if (useTimingHistory.getState().pinnedId !== panelId) {
          anchorRef.current?.focus();
          useTimingHistory.getState().dismiss(panelId);
        }
      }
    }
    function onPointerDown(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !anchorRef.current?.contains(event.target) &&
        !panelRef.current?.contains(event.target)
      ) {
        useTimingHistory.getState().dismiss(panelId);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, panelId]);

  function handleBlur(target: EventTarget | null) {
    if (
      !(target instanceof Node) ||
      (!anchorRef.current?.contains(target) && !panelRef.current?.contains(target))
    ) {
      scheduleClose();
    }
  }

  const alignClass = alignStart
    ? "justify-start text-left"
    : alignEnd
      ? "justify-end text-right"
      : "justify-center text-center";
  const padClass = TIMING_HISTORY_CELL_PAD[cellPad];

  if (!enabled) return <>{children}</>;

  return (
    <>
      <span className="relative block size-full min-h-full">
        <button
          ref={anchorRef}
          type="button"
          aria-label={triggerLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onMouseEnter={scheduleShow}
          onMouseLeave={scheduleClose}
          onFocus={showNow}
          onBlur={(event) => handleBlur(event.relatedTarget)}
          onClick={(event) => {
            event.stopPropagation();
            onActivate?.();
            cancelOpen();
            cancelClose();
            useTimingHistory.getState().show(panelId, true);
          }}
          className={`absolute inset-0 z-10 flex size-full items-center rounded-sm hover:bg-fg/5 ${padClass} ${alignClass}`}
        />
        <span className={`relative flex size-full min-h-full items-center ${padClass} ${alignClass}`} aria-hidden="true">
          {children}
        </span>
      </span>
      {open && createPortal(
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={dialogLabel}
          style={position}
          className="fixed z-popover w-[min(420px,92vw)] overflow-hidden rounded-sm border border-panel bg-surface text-left shadow-2xl"
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          onFocusCapture={cancelClose}
          onBlurCapture={(event) => handleBlur(event.relatedTarget)}
          onClick={(event) => event.stopPropagation()}
        >
          <TimingHistoryPanelHeader
            title={title}
            meta={identity}
            pinned={pinned}
            closeLabel={closeLabel}
            onClose={() => {
              anchorRef.current?.focus();
              useTimingHistory.getState().close(panelId);
            }}
          />
          {driver && <DriverProfileStrip driver={driver} chartToggle={chartToggle} chartsVisible={chartsVisible} />}
          <div className="max-h-[min(24rem,60dvh)] overflow-y-auto overscroll-contain pt-2">
            {content}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Headshot, team bar, name and team, as in the Timing tower's driver column. */
function DriverProfileStrip({
  driver, chartToggle, chartsVisible,
}: {
  driver: Driver;
  chartToggle: boolean;
  chartsVisible: boolean;
}) {
  const color = teamColor(driver.team_colour);
  return (
    <div className="flex items-center gap-2 border-b border-panel bg-track px-2 py-1.5">
      <DriverHeadshot driver={driver} accent={color} size="sm" />
      <span className="h-6 w-[3px] shrink-0 rounded-sm" style={{ background: color }} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-compact font-bold text-fg">
          {driver.full_name || driver.broadcast_name || driver.name_acronym}
        </span>
        <span className="block truncate text-tiny uppercase tracking-wider text-muted">
          {[driver.team_name, `#${driver.driver_number}`].filter(Boolean).join(" · ")}
        </span>
      </span>
      {chartToggle && (
        <button
          type="button"
          aria-pressed={chartsVisible}
          onClick={() => useSettings.getState().setSetting("timingHistoryChartsVisible", !chartsVisible)}
          className={buttonClass("quiet", "sm")}
        >
          {chartsVisible ? "Hide chart" : "Show chart"}
        </button>
      )}
    </div>
  );
}
