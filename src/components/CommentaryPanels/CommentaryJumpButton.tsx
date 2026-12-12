import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import { formatSessionElapsedTime } from "@/components/CommentaryPanels/commentaryList";

export const COMMENTARY_JUMP_BUTTON_CLASS =
  "flex h-6 w-6 shrink-0 items-center justify-center border border-panel text-muted transition-colors group-hover/commentary:border-muted group-hover/commentary:text-white hover:!border-f1red hover:bg-f1red hover:!text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-f1red";

const JUMP_BUTTON_TOOLTIP_CLASS =
  "whitespace-nowrap border border-panel border-l-2 border-l-f1red bg-track px-2.5 py-1.5 text-caption font-medium normal-case leading-4 tracking-normal text-fg shadow-[0_12px_28px_rgba(0,0,0,0.4)]";

export function jumpButtonAriaName(
  ms: number,
  label: string,
  nameOverride?: string,
): string {
  const target = Math.max(0, ms);
  return nameOverride ?? `Jump to ${label} at ${formatSessionElapsedTime(target)}`;
}

/** Short hover copy — time only, since the row already shows what happened. */
export function jumpButtonHoverTitle(ms: number): string {
  return `Jump to ${formatSessionElapsedTime(Math.max(0, ms))}`;
}

type Props = Readonly<{
  /** Session-relative ms of the event. */
  ms: number;
  /** What the row describes, for the accessible name ("Jump to <label> at 12:34"). */
  label: string;
  /** Full accessible name, replacing the "Jump to …" wording. */
  name?: string;
  onJump: (ms: number) => void;
}>;

function JumpButtonTooltip({
  show, anchorRef, children,
}: Readonly<{
  show: boolean;
  anchorRef: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}>) {
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!show) return;
    function updatePosition() {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      setPosition({ top: rect.top - 8, left: rect.right });
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [show, anchorRef]);

  if (!show || typeof document === "undefined") return null;

  return createPortal(
    <span
      role="tooltip"
      style={{ top: position.top, left: position.left }}
      className={`pointer-events-none fixed z-tooltip w-max -translate-x-full -translate-y-full ${JUMP_BUTTON_TOOLTIP_CLASS}`}
    >
      {children}
    </span>,
    document.body,
  );
}

/** Per-row link button that seeks the playhead to a commentary item. */
export function CommentaryJumpButton({ ms, label, name: nameOverride, onJump }: Props) {
  const [showTip, setShowTip] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const target = Math.max(0, ms);
  const name = jumpButtonAriaName(target, label, nameOverride);
  const hoverTitle = jumpButtonHoverTitle(target);
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onJump(target);
        }}
        onMouseEnter={() => setShowTip(true)}
        onMouseLeave={() => setShowTip(false)}
        onFocus={() => setShowTip(true)}
        onBlur={() => setShowTip(false)}
        className={COMMENTARY_JUMP_BUTTON_CLASS}
        aria-label={name}
        title={hoverTitle}
      >
        <ChevronRight size={11} strokeWidth={2.4} aria-hidden="true" />
      </button>
      <JumpButtonTooltip show={showTip} anchorRef={anchorRef}>
        Jump to{" "}
        <span className="font-mono font-semibold tabular-nums">{formatSessionElapsedTime(target)}</span>
      </JumpButtonTooltip>
    </>
  );
}
