import type { ReactNode } from "react";
import { X } from "lucide-react";

/** Red title bar shared by timing hover dialogs and the race-control ticker history panel. */
export function TimingHistoryPanelHeader({
  title,
  meta,
  pinned = false,
  pinnedBeforeMeta = false,
  closeLabel,
  onClose,
}: {
  title: string;
  meta?: ReactNode;
  pinned?: boolean;
  /** Race-control history shows the pin chip before the message count. */
  pinnedBeforeMeta?: boolean;
  closeLabel: string;
  onClose: () => void;
}) {
  const pinnedChip = pinned ? (
    <span
      className="shrink-0 rounded-sm border border-white/30 px-1 text-micro font-bold uppercase tracking-caps"
      role="status"
    >
      Pinned
    </span>
  ) : null;
  const metaChip = meta ? (
    <span className="ml-auto shrink-0 text-caption font-bold uppercase tracking-wider">
      {meta}
    </span>
  ) : null;

  return (
    <div className="flex h-6 items-center justify-between gap-2 bg-f1red px-2 text-white">
      <span className="min-w-0 truncate text-tiny font-black uppercase tracking-caps">
        {title}
      </span>
      {pinnedBeforeMeta ? pinnedChip : metaChip}
      {pinnedBeforeMeta ? metaChip : pinnedChip}
      <button
        type="button"
        onClick={onClose}
        aria-label={closeLabel}
        className="flex h-5 w-5 shrink-0 items-center justify-center border border-white/30 transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
      >
        <X size={12} aria-hidden="true" />
      </button>
    </div>
  );
}