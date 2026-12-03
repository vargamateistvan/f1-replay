import type { Driver } from "@/api/types";
import { DriverHeadshot } from "@/components/DriverHeadshot/DriverHeadshot";
import { teamColor } from "@/utils/color";

interface Props {
  readonly driver: Driver | undefined;
  readonly driverNumber: number;
  readonly label?: string;
}

/** Headshot, team-colour bar and acronym, as in the Timing tower's driver column. */
export function TrackerDriverLabel({ driver, driverNumber, label }: Props) {
  const color = teamColor(driver?.team_colour);
  return (
    <span className="flex min-w-0 items-center gap-1">
      <DriverHeadshot driver={driver} accent={color} size="xxs" />
      <span
        className="h-3 w-[2px] shrink-0 rounded-sm"
        style={{ background: color }}
        aria-hidden="true"
      />
      <span className={label === undefined
        ? "min-w-0 truncate text-tiny font-bold uppercase tracking-wider text-fg min-[390px]:text-caption"
        : "min-w-0 truncate text-compact font-semibold text-fg"}>
        {label ?? driver?.name_acronym ?? driverNumber}
      </span>
    </span>
  );
}
