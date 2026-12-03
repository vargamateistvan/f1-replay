import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Driver } from "@/api/types";
import { buttonClass } from "@/components/Button/buttonClass";
import { DriverHeadshot } from "@/components/DriverHeadshot/DriverHeadshot";
import { teamColor } from "@/utils/color";
import { useTimingHistory } from "@/stores/timingHistory";
import { useSettings } from "@/stores/settings";
import {
  TIMING_HISTORY_CLOSE_DELAY_MS,
  TIMING_HISTORY_VIEWPORT_PAD,
} from "@/constants";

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
  children: ReactNode;
}) {
  const masterEnabled = useSettings((state) => state.timingHoverDialogsEnabled);
  const chartsVisible = useSettings((state) => state.timingHistoryChartsVisible);
  const enabled = masterEnabled && dialogEnabled;
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const anchorRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const panelId = useId();
  const active = useTimingHistory((state) => state.activeId === panelId);
  const pinned = useTimingHistory((state) => state.pinnedId === panelId);
  const open = enabled && active;

  function cancelClose() {
    clearTimeout(closeTimer.current);
  }

  function show() {
    cancelClose();
    useTimingHistory.getState().show(panelId);
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = setTimeout(
      () => useTimingHistory.getState().dismiss(panelId),
      TIMING_HISTORY_CLOSE_DELAY_MS,
    );
  }

  useEffect(() => {
    if (!enabled) useTimingHistory.getState().close(panelId);
    return () => {
      clearTimeout(closeTimer.current);
      useTimingHistory.getState().close(panelId);
    };
  }, [enabled, panelId]);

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

  if (!enabled) return <>{children}</>;

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        aria-label={triggerLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onMouseEnter={show}
        onMouseLeave={scheduleClose}
        onFocus={show}
        onBlur={(event) => handleBlur(event.relatedTarget)}
        onClick={(event) => {
          event.stopPropagation();
          onActivate?.();
          cancelClose();
          useTimingHistory.getState().show(panelId, true);
        }}
        className={`flex w-full items-center rounded-sm hover:bg-fg/5 ${alignStart ? "justify-start text-left" : alignEnd ? "justify-end text-right" : "justify-center"}`}
      >
        {children}
      </button>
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
          <div className="flex h-6 items-center justify-between gap-2 bg-f1red px-2 text-white">
            <span className="min-w-0 truncate text-tiny font-black uppercase tracking-caps">
              {title}
            </span>
            <span className="ml-auto shrink-0 text-caption font-bold uppercase tracking-wider">
              {identity}
            </span>
            {pinned && (
              <span className="shrink-0 rounded-sm border border-white/30 px-1 text-micro font-bold uppercase tracking-caps" role="status">
                Pinned
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                anchorRef.current?.focus();
                useTimingHistory.getState().close(panelId);
              }}
              aria-label={closeLabel}
              className="flex h-5 w-5 shrink-0 items-center justify-center border border-white/30 transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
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
