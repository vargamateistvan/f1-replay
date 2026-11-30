import { TELEMETRY_SHIFT_LIGHTS } from "@/constants";
import {
  drsState,
  shiftLightTone,
  shiftLightsLit,
  type DrsState,
  type ShiftLightTone,
} from "@/components/FocusedTelemetry/hudModel";

const SHIFT_LIGHT_CLASS: Record<ShiftLightTone, string> = {
  green: "bg-green",
  red: "bg-red",
  blue: "bg-blue",
};

const DRS_CLASS: Record<DrsState, string> = {
  open: "bg-green text-green-on shadow-[0_0_8px_rgb(var(--color-green)/0.6)]",
  eligible: "border border-green-line bg-green-tint text-green-fg",
  off: "border border-panel text-faint",
};

const DRS_TITLE: Record<DrsState, string> = {
  open: "DRS open",
  eligible: "DRS eligible",
  off: "DRS closed",
};

const DRS_STATE_LABEL: Record<DrsState, string> = {
  open: "DRS OPEN",
  eligible: "DRS READY",
  off: "DRS OFF",
};

export function TelemetryGear({
  gear,
  size = "widget",
  showLabel = false,
}: {
  gear: number;
  size?: "panel" | "widget" | "compact";
  showLabel?: boolean;
}) {
  const neutral = gear === 0;
  const sizeClass =
    size === "panel"
      ? "h-7 w-7 text-lg"
      : size === "widget"
        ? "h-5 w-5 text-compact"
        : "h-4 w-4 text-caption";

  const readout = (
    <span
      className={`flex shrink-0 items-center justify-center rounded-sm border font-mono font-black leading-none tabular-nums ${sizeClass} ${
        neutral
          ? "border-orange-line bg-orange-tint text-orange-fg"
          : "border-line bg-panel text-fg"
      }`}
      title={neutral ? "Neutral" : `Gear ${gear}`}
    >
      {neutral ? "N" : gear}
    </span>
  );

  if (!showLabel) return readout;
  return (
    <span className="flex shrink-0 flex-col items-center gap-1">
      <span
        className={`font-bold uppercase leading-none tracking-widest text-muted ${size === "widget" ? "text-tiny" : "text-micro"}`}
      >
        Gear
      </span>
      {readout}
    </span>
  );
}

export function TelemetryShiftLights({
  rpm,
  widget,
  compact = false,
  showLabel = true,
}: {
  rpm: number;
  widget?: boolean;
  compact?: boolean;
  showLabel?: boolean;
}) {
  const rounded = Math.max(0, Math.round(rpm));
  const lit = shiftLightsLit(rounded);
  const atShift = lit === TELEMETRY_SHIFT_LIGHTS;
  const indicatorSize = compact ? "h-[3px] w-[3px]" : "h-1.5 w-1.5";

  return (
    <span
      role="img"
      aria-label={`${rounded} rpm`}
      className={`flex shrink-0 flex-col ${compact ? "gap-0.5" : widget ? "gap-0.5" : "gap-1"}`}
    >
      <span className={`flex items-baseline gap-2 ${showLabel ? "justify-between" : "justify-end"}`}>
        {showLabel && (
          <span
            className={`font-bold uppercase leading-none tracking-widest text-muted ${widget ? "text-tiny" : "text-micro"}`}
          >
            RPM
          </span>
        )}
        <span
          className={`font-mono font-bold leading-none tabular-nums text-fg ${compact ? "text-tiny" : widget ? "text-caption" : "text-compact"}`}
        >
          {rounded}
        </span>
      </span>
      <span className={`flex items-center ${compact ? "gap-px" : "gap-[2px]"}`}>
        {Array.from({ length: TELEMETRY_SHIFT_LIGHTS }, (_, i) => (
          <span
            key={i}
            className={`${indicatorSize} rounded-full transition-colors duration-100 motion-reduce:transition-none ${
              i < lit
                ? atShift
                  ? "bg-blue animate-pulse motion-reduce:animate-none"
                  : SHIFT_LIGHT_CLASS[shiftLightTone(i)]
                : "bg-panel"
            }`}
          />
        ))}
      </span>
    </span>
  );
}

export function TelemetryPedals({
  throttle,
  brake,
  widget,
  compact = false,
}: {
  throttle: number;
  brake: number;
  widget?: boolean;
  compact?: boolean;
}) {
  const throttlePct = Math.max(0, Math.min(100, Math.round(throttle)));
  const brakePct = Math.max(0, Math.min(100, Math.round(brake)));

  return (
    <span
      role="img"
      aria-label={`Throttle ${throttlePct}%, brake ${brakePct}%`}
      className={`flex shrink-0 flex-col ${compact ? "gap-0.5" : widget ? "gap-0.5" : "gap-1"}`}
    >
      <PedalBar label="Thr" value={throttlePct} widget={widget} compact={compact} />
      <PedalBar label="Brk" value={brakePct} widget={widget} compact={compact} />
    </span>
  );
}

function PedalBar({
  label,
  value,
  widget,
  compact,
}: {
  label: string;
  value: number;
  widget?: boolean;
  compact: boolean;
}) {
  const barClass = label === "Thr" ? "bg-green" : "bg-red";

  return (
    <span className={`flex items-center ${compact ? "gap-1" : "gap-1.5"}`}>
      <span
        className={`font-bold uppercase leading-none tracking-widest text-muted ${compact ? "w-4 text-micro" : `w-6 ${widget ? "text-tiny" : "text-micro"}`}`}
      >
        {label}
      </span>
      <span
        className={`overflow-hidden rounded-sm bg-panel ${compact ? "h-1.5 w-6" : "h-1.5 w-16 sm:w-20"}`}
      >
        <span
          className={`block h-full transition-[width] duration-200 ease-out motion-reduce:transition-none ${barClass}`}
          style={{ width: `${value}%` }}
        />
      </span>
      <span
        className={`w-[3ch] text-right font-mono leading-none tabular-nums text-fg/80 ${compact ? "text-micro" : widget ? "text-caption" : "text-tiny"}`}
      >
        {value}
      </span>
    </span>
  );
}

export function TelemetryDrsBadge({
  drs,
  compact = false,
  showState = false,
}: {
  drs: number | null;
  compact?: boolean;
  showState?: boolean;
}) {
  const state = drsState(drs);
  if (state === null) return null;

  return (
    <span
      className={`shrink-0 rounded-sm uppercase leading-none tracking-widest transition-colors duration-150 motion-reduce:transition-none ${compact ? "px-1 py-[3px] text-micro" : "px-1.5 py-1 text-caption"} font-black ${DRS_CLASS[state]}`}
      title={`${DRS_TITLE[state]} (raw value ${drs})`}
    >
      {showState ? DRS_STATE_LABEL[state] : "DRS"}
    </span>
  );
}

