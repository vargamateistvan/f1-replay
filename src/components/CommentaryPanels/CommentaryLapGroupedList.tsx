import type { ReactNode } from "react";
import {
  COMMENTARY_GROUP_CLASS,
  COMMENTARY_GROUP_HEADER_CLASS,
  COMMENTARY_GROUP_ITEMS_CLASS,
  commentaryGroupLabel,
} from "@/components/CommentaryPanels/commentaryList";

type LapGroup<T> = Readonly<{
  lapNumber: number | null;
  events: readonly T[];
}>;

/** Lap headers plus a list of rows — shared by catch-up and timing hover event feeds. */
export function CommentaryLapGroupedList<T>({
  groups,
  sessionType,
  renderEvent,
  className = "space-y-2",
}: {
  groups: readonly LapGroup<T>[];
  sessionType?: string;
  renderEvent: (event: T, index: number) => ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {groups.map((group, groupIndex) => (
        <div
          key={`${group.lapNumber ?? "session"}-${groupIndex}`}
          className={COMMENTARY_GROUP_CLASS}
        >
          <div className={COMMENTARY_GROUP_HEADER_CLASS}>
            {commentaryGroupLabel(sessionType, group.lapNumber)}
          </div>
          <div className={COMMENTARY_GROUP_ITEMS_CLASS}>
            {group.events.map((event, index) => renderEvent(event, index))}
          </div>
        </div>
      ))}
    </div>
  );
}