import type { ReactNode } from "react";
import type { Driver, Pit, Stint } from "@/api/types";
import { PitFeed } from "@/components/Pits/PitFeed";
import { useSettings } from "@/stores/settings";
import type { TimingHistoryCellPad } from "@/constants";
import type { PitBattle } from "@/utils/undercut";
import { TimingHistoryPopover } from "./TimingHistoryPopover";
import { jumpToSessionTime } from "./timingHistoryJump";

export function DriverPitHistory({
  driver,
  drivers,
  pitBattles,
  driverNumber,
  pits,
  stints,
  sessionTimeMs,
  sessionStartMs,
  label,
  cellPad,
  children,
}: {
  driver?: Driver;
  drivers: Driver[];
  pitBattles?: PitBattle[];
  driverNumber: number;
  pits: Pit[];
  stints: Stint[];
  sessionTimeMs: number;
  sessionStartMs: number;
  label: string;
  cellPad?: TimingHistoryCellPad;
  children: ReactNode;
}) {
  const enabled = useSettings((s) => s.timingPitHistoryEnabled);
  const identity = driver?.name_acronym ?? String(driverNumber);
  return (
    <TimingHistoryPopover
      enabled={enabled}
      cellPad={cellPad}
      title="Pit stops"
      identity={identity}
      driver={driver}
      triggerLabel={`${label} for ${identity}: show pit stops`}
      dialogLabel={`Pit stops for ${identity}`}
      closeLabel="Close pit stops"
      content={
        <PitFeed
          compact
          entries={pits.filter((pit) => pit.driver_number === driverNumber)}
          pitBattles={pitBattles}
          stints={stints}
          drivers={drivers}
          sessionTimeMs={sessionTimeMs}
          sessionStartMs={sessionStartMs}
          onJump={jumpToSessionTime}
        />
      }
    >
      {children}
    </TimingHistoryPopover>
  );
}
