import type { Driver } from "@/api/types";
import { TOAST_KIND_CHIP_META } from "@/constants";
import { TOKEN_HEX } from "@/designTokens";
import { formatPitDuration } from "@/utils/pit";
import { formatTimeSeconds } from "@/utils/time";
import { formatBattleGain, pitBattleHeadline } from "@/utils/undercut";
import { toSafeExternalUrl } from "@/utils/url";
import { RadioPlayback } from "@/components/RadioAudio";
import { TyreChange } from "@/components/TyreChange/TyreChange";
import type {
  FastestLapPayload,
  FlagPayload,
  OvertakePayload,
  PitPayload,
  RadioPayload,
  ToastEvent,
  UndercutPayload,
} from "@/timeline/events";
import {
  CommentaryDriver,
  CommentaryRow,
  type CommentaryBadge,
} from "@/components/CommentaryPanels/CommentaryRow";

const FLAG_COLORS: Record<string, string> = {
  RED: TOKEN_HEX.f1red,
  SAFETY_CAR: TOKEN_HEX.orange,
  VIRTUAL_SC: TOKEN_HEX.orange,
  VIRTUAL_SAFETY_CAR: TOKEN_HEX.orange,
  YELLOW: TOKEN_HEX.yellow,
  DOUBLE_YELLOW: TOKEN_HEX.yellow,
  CHEQUERED: "#ffffff",
  BLUE: "#3d78ff",
};

const DARK_FLAG_TEXT = new Set(["YELLOW", "DOUBLE_YELLOW", "CHEQUERED"]);

function flagBadge(flag: string) {
  return {
    label: flag.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    color: FLAG_COLORS[flag] ?? TOKEN_HEX.faint,
    text: DARK_FLAG_TEXT.has(flag) ? "#000" : "#fff",
  };
}

function kindBadge(
  kind: ToastEvent["kind"],
  label = TOAST_KIND_CHIP_META[kind].badge ?? "",
): CommentaryBadge {
  const style = TOAST_KIND_CHIP_META[kind];
  return { label, style: { backgroundColor: style.color, color: style.text } };
}

function fmtLapTime(sec: number): string {
  return formatTimeSeconds(sec) ?? "—";
}

export function toastEventLapNumber(ev: ToastEvent): number | null {
  const payload = ev.payload as {
    lapNumber?: number | null;
    firstStopLap?: number | null;
  };
  if (typeof payload.lapNumber === "number") return payload.lapNumber;
  return typeof payload.firstStopLap === "number" ? payload.firstStopLap : null;
}

export function groupToastEventsByLap(events: readonly ToastEvent[]) {
  const groups: { lapNumber: number | null; events: ToastEvent[] }[] = [];
  for (const event of events) {
    const lapNumber = toastEventLapNumber(event);
    const current = groups.at(-1);
    if (current && current.lapNumber === lapNumber) {
      current.events.push(event);
    } else {
      groups.push({ lapNumber, events: [event] });
    }
  }
  return groups;
}

/** One catch-up / toast timeline row in the same compact CommentaryRow shape as hover dialogs. */
export function ToastEventCommentaryRow({
  event,
  driverMap,
  playingUrl,
  onToggleRadio,
  onJump,
  jumpName,
  compact = true,
}: {
  event: ToastEvent;
  driverMap: Map<number, Driver>;
  playingUrl: string | null;
  onToggleRadio: (url: string) => void;
  onJump?: (ms: number) => void;
  jumpName?: string;
  compact?: boolean;
}) {
  const style = TOAST_KIND_CHIP_META[event.kind];
  const shared = {
    compact,
    ms: event.ms,
    onJump,
    jumpName,
  };

  switch (event.kind) {
    case "fastest_lap": {
      const p = event.payload as FastestLapPayload;
      return (
        <CommentaryRow
          {...shared}
          accent={style.color}
          badge={kindBadge(event.kind)}
          title={
            <CommentaryDriver
              driver={driverMap.get(p.driverNumber)}
              driverNumber={p.driverNumber}
              showName
            />
          }
          meta={
            <span className="font-bold" style={{ color: style.color }}>
              {fmtLapTime(p.lapTime)}
            </span>
          }
        />
      );
    }

    case "flag":
    case "penalty":
    case "investigation": {
      const p = event.payload as FlagPayload;
      const flag = event.kind === "flag" ? flagBadge(p.flag) : null;
      const accent = flag?.color ?? style.color;
      return (
        <CommentaryRow
          {...shared}
          accent={accent}
          badge={
            flag
              ? {
                  label: flag.label,
                  style: { backgroundColor: flag.color, color: flag.text },
                }
              : kindBadge(event.kind)
          }
          titleLines="all"
          title={p.message}
        />
      );
    }

    case "overtake": {
      const p = event.payload as OvertakePayload;
      return (
        <CommentaryRow
          {...shared}
          accent={style.color}
          badge={kindBadge(event.kind, "PASS")}
          title={
            <>
              <CommentaryDriver
                driver={driverMap.get(p.overtaking)}
                driverNumber={p.overtaking}
              />{" "}
              <span className="font-normal text-muted">passed</span>{" "}
              <CommentaryDriver
                driver={driverMap.get(p.overtaken)}
                driverNumber={p.overtaken}
              />
            </>
          }
          meta={p.position ? <span>for P{p.position}</span> : undefined}
        />
      );
    }

    case "undercut": {
      const p = event.payload as UndercutPayload;
      return (
        <CommentaryRow
          {...shared}
          accent={style.color}
          badge={kindBadge(event.kind, p.kind === "undercut" ? "UNDERCUT" : "OVERCUT")}
          title={
            <>
              <CommentaryDriver
                driver={driverMap.get(p.attacker)}
                driverNumber={p.attacker}
              />{" "}
              <span className="font-normal text-muted">vs</span>{" "}
              <CommentaryDriver
                driver={driverMap.get(p.defender)}
                driverNumber={p.defender}
              />
            </>
          }
          meta={
            <>
              <span className="text-fg/80">{pitBattleHeadline(p)}</span>
              {p.attackerGainS !== null && (
                <span>{formatBattleGain(p.attackerGainS)}</span>
              )}
            </>
          }
        />
      );
    }

    case "pit": {
      const p = event.payload as PitPayload;
      const hasDuration = typeof p.pitDuration === "number";
      const hasTyres = Boolean(p.tyreOff || p.tyreOn);
      return (
        <CommentaryRow
          {...shared}
          accent={style.color}
          badge={kindBadge(event.kind)}
          title={
            <CommentaryDriver
              driver={driverMap.get(p.driverNumber)}
              driverNumber={p.driverNumber}
              showName
            />
          }
          meta={
            hasDuration || hasTyres ? (
              <>
                {hasDuration && (
                  <span className="text-fg/70">
                    {formatPitDuration(p.pitDuration!) ?? "—"} stop
                  </span>
                )}
                {hasTyres && (
                  <TyreChange off={p.tyreOff} on={p.tyreOn} compact />
                )}
              </>
            ) : undefined
          }
        />
      );
    }

    case "radio": {
      const p = event.payload as RadioPayload;
      const recordingUrl = toSafeExternalUrl(p.recordingUrl);
      const isPlaying = recordingUrl !== null && playingUrl === recordingUrl;
      return (
        <CommentaryRow
          {...shared}
          accent={style.color}
          badge={kindBadge(event.kind)}
          title={
            <CommentaryDriver
              driver={driverMap.get(p.driverNumber)}
              driverNumber={p.driverNumber}
              showName
            />
          }
          actions={
            <RadioPlayback
              src={recordingUrl}
              playing={isPlaying}
              driverNumber={p.driverNumber}
              playbackId={event.id}
              onToggle={() => recordingUrl && onToggleRadio(recordingUrl)}
              onEnded={() => recordingUrl && onToggleRadio(recordingUrl)}
            />
          }
        />
      );
    }

    default:
      return null;
  }
}