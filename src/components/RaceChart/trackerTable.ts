// Shared look of the driver tracker's tabular tabs (Timing, Tyre Strategy, Tyre Deg).

export const TRACKER_HEADER_CELL =
  "py-1.5 px-1.5 text-tiny font-bold uppercase tracking-caps text-muted select-none sm:px-2";
export const TRACKER_HEADER_CELL_COMPACT =
  "py-1 px-1.5 text-tiny font-bold uppercase tracking-widest text-muted select-none sm:px-2";
export const TRACKER_HEADER_ROW = "sticky top-0 z-10 border-b border-panel bg-track";
/** Toolbar strip above a tracker table or chart. */
export const TRACKER_TOOLBAR =
  "flex shrink-0 items-center gap-2 border-b border-panel bg-track px-2 py-1.5 sm:px-3";
/** Toolbar caption, styled like a column header. */
export const TRACKER_TOOLBAR_LABEL =
  "min-w-0 flex-1 truncate text-tiny font-bold uppercase tracking-caps text-muted";
export const TRACKER_ROW = "border-b border-panel transition-colors";
export const TRACKER_ROW_HEIGHT = "h-[30px]";
export const TRACKER_POSITION = "font-black text-xs tabular-nums text-fg/90";

/** Row background: selected, then zebra stripes by display index. */
export function trackerRowBackground(index: number, selected: boolean): string {
  if (selected) return "bg-panel";
  if (index % 2 === 1) return "bg-fg/[0.02] hover:bg-fg/[0.06]";
  return "hover:bg-fg/[0.06]";
}

/** Timing hover-dialog history tables (gap, lap, sector, position). */
export const TRACKER_HISTORY_HEAD = "border-b border-panel bg-track";
export const TRACKER_HISTORY_HEAD_CELL =
  "px-2 py-1 text-tiny font-bold uppercase tracking-caps text-muted select-none";
export const TRACKER_HISTORY_ROW = `${TRACKER_ROW} ${TRACKER_ROW_HEIGHT} hover:bg-fg/[0.06]`;
export const TRACKER_HISTORY_CELL = "px-2 py-1";
