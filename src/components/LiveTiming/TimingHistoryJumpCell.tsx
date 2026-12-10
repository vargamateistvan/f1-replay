import { CommentaryJumpButton } from "@/components/CommentaryPanels/CommentaryJumpButton";
import { TRACKER_HISTORY_CELL, TRACKER_HISTORY_HEAD_CELL } from "@/components/RaceChart/trackerTable";
import { jumpToSessionTime } from "./timingHistoryJump";

export const TIMING_HISTORY_JUMP_HEAD_CELL =
  `${TRACKER_HISTORY_HEAD_CELL} w-7 p-0`;

export function TimingHistoryJumpCell({
  ms, label,
}: Readonly<{ ms: number | undefined; label: string }>) {
  return (
    <td className={`${TRACKER_HISTORY_CELL} w-7 p-0 align-middle`}>
      {ms !== undefined && (
        <div className="flex justify-center py-0.5">
          <CommentaryJumpButton ms={ms} label={label} onJump={jumpToSessionTime} />
        </div>
      )}
    </td>
  );
}