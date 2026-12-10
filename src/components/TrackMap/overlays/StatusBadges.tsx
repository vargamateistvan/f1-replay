import type { CSSProperties } from "react";
import { DriverHeadshot } from "@/components/DriverHeadshot";
import { FOCUS_RING } from "@/components/Button/buttonClass";
import { TooltipCard } from "@/components/TooltipCard/TooltipCard";
import { START_LIGHT_COUNT } from "@/constants";
import { teamColor } from "@/utils/color";
import type { StatusBadge } from "../statusBadges";
import { TOKEN_HEX } from "@/designTokens";

// Same #111/#fff checker as the finish line and the timing-tower FIN chip.
const CHEQUERED_SWATCH_STYLE: CSSProperties = {
  backgroundColor: "#fff",
  backgroundImage:
    "conic-gradient(#111 25%, transparent 0 50%, #111 0 75%, transparent 0)",
  backgroundSize: "5px 5px",
};

const START_LIGHT_ON_STYLE: CSSProperties = {
  background: TOKEN_HEX.f1red,
  boxShadow:
    "0 0 6px 2px rgba(232,0,45,0.65), inset 0 1px 0 rgba(255,100,100,0.35)",
};

const START_LIGHT_OFF_STYLE: CSSProperties = {
  background: "#1e0808",
  boxShadow: "inset 0 0 0 1px #3a1414",
};

function ChequeredSwatch() {
  return (
    <span
      aria-hidden="true"
      className="h-2.5 w-3"
      style={CHEQUERED_SWATCH_STYLE}
    />
  );
}

function BadgeTooltip({ badge }: { badge: StatusBadge }) {
  if (!badge.tooltip) return null;
  return (
    <div className="pointer-events-none absolute top-full left-1/2 z-tooltip mt-1 hidden w-max max-w-[min(90vw,22rem)] -translate-x-1/2 group-hover:block group-focus-within:block">
      <TooltipCard
        title={badge.tooltip.title}
        text={badge.tooltip.text}
        accentClassName={badge.fiaLogo ? "bg-blue" : undefined}
        className="relative block normal-case tracking-normal"
      />
    </div>
  );
}

function StatusBadgeChip({ badge }: { badge: StatusBadge }) {
  const interactive = badge.tooltip != null;
  return (
    <div
      className={`relative ${interactive ? "group pointer-events-auto" : ""}`}
    >
      <div
        tabIndex={interactive ? 0 : undefined}
        className={`border px-2 py-0.5 text-tiny font-black uppercase tracking-eyebrow flex items-center gap-1.5 shadow-md rounded-sm ${interactive ? FOCUS_RING : ""}`}
        style={{
          background: badge.bg,
          borderColor: badge.border,
          color: badge.text,
        }}
        aria-describedby={interactive ? `${badge.key}-tooltip` : undefined}
      >
        {badge.driver && (
          <DriverHeadshot
            driver={badge.driver}
            accent={teamColor(badge.driver.team_colour)}
            size="xs"
          />
        )}
        {badge.chequered && <ChequeredSwatch />}
        {badge.fiaLogo && (
          <img
            src="/fia-logo.png"
            alt=""
            className="h-5 w-auto shrink-0"
            draggable={false}
          />
        )}
        <span
          className={
            badge.fiaLogo ? "max-w-[min(90vw,28rem)] truncate" : undefined
          }
        >
          {badge.label}
        </span>
        {badge.chequered && <ChequeredSwatch />}
      </div>
      {badge.tooltip && (
        <div id={`${badge.key}-tooltip`}>
          <BadgeTooltip badge={badge} />
        </div>
      )}
    </div>
  );
}

/** Status chips stacked at the top centre of the map. */
export function StatusBadges({ badges, positioned = true }: { badges: readonly StatusBadge[]; positioned?: boolean }) {
  if (!badges.length) return null;
  return (
    <div className={`pointer-events-none flex flex-col items-center gap-1 ${positioned ? "absolute top-2 left-1/2 z-20 -translate-x-1/2" : ""}`}>
      {badges.map((badge) =>
        badge.lightsLit !== undefined ? (
          <div
            key={badge.key}
            role="img"
            aria-label={badge.label}
            className="flex items-center gap-[5px] rounded-sm border p-1.5 shadow-md"
            style={{ background: badge.bg, borderColor: badge.border }}
          >
            {Array.from({ length: START_LIGHT_COUNT }, (_, i) => (
              <span
                key={i}
                className="h-[15px] w-[15px] rounded-full"
                style={
                  i < (badge.lightsLit ?? 0)
                    ? START_LIGHT_ON_STYLE
                    : START_LIGHT_OFF_STYLE
                }
              />
            ))}
          </div>
        ) : (
          <StatusBadgeChip key={badge.key} badge={badge} />
        ),
      )}
    </div>
  );
}
