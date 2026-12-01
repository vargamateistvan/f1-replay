import type { ReactNode } from "react";
import {
  COMMENTARY_GROUP_HEADER_CLASS,
  commentaryGroupLabel,
} from "@/components/CommentaryPanels/commentaryList";

export function TimingHistoryLapGroup({
  lap, columns, detail, children,
}: {
  lap: number;
  columns: number;
  detail?: ReactNode;
  children: ReactNode;
}) {
  const label = commentaryGroupLabel(undefined, lap);
  return (
    <tbody aria-label={label}>
      <tr>
        <th scope="rowgroup" colSpan={columns} className="sticky top-0 z-10 bg-track p-0 text-left">
          <div className={`${COMMENTARY_GROUP_HEADER_CLASS} font-sans`}>
            {label}
            {detail && <span className="ml-auto normal-case tracking-normal">{detail}</span>}
          </div>
        </th>
      </tr>
      {children}
    </tbody>
  );
}
