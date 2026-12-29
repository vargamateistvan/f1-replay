import { memo } from "react";
import type { MapPitWindow } from "../usePitWindow";
import { PIT_MARKER_LABEL_PROPS, pitMarkerLabelAt } from "../pitMarkerLabel";
import { projectToSvg, type TrackGeometry } from "../trackGeometry";

/**
 * Dashed "ghost" car where the focused driver would rejoin if they pitted
 * now: the spot they occupied `pit loss` seconds ago, which is where the cars
 * they would come out among are right now. With `inPit` the car is already in
 * the pit lane and the ghost is where it will rejoin.
 */
export const PitRejoinGhost = memo(function PitRejoinGhost({
  geom,
  ghost,
  labelTravel,
  color,
  position,
  rotationDeg,
  inPit = false,
}: {
  geom: TrackGeometry;
  ghost: NonNullable<MapPitWindow["ghost"]>;
  labelTravel: MapPitWindow["labelTravel"];
  color: string;
  position: number;
  rotationDeg: number;
  inPit?: boolean;
}) {
  const { sx, sy } = projectToSvg(geom, ghost.x, ghost.y);
  const label = pitMarkerLabelAt(geom, ghost.x, ghost.y, labelTravel, rotationDeg);
  return (
    <g pointerEvents="none" data-testid="pit-rejoin-ghost">
      <g transform={`translate(${sx.toFixed(1)},${sy.toFixed(1)})`}>
        <circle r={9} fill={color} opacity={0.12} />
        <circle
          r={6}
          fill="none"
          stroke={color}
          strokeWidth={1.4}
          strokeDasharray="2.4 1.8"
          opacity={0.95}
        />
        <circle r={1.6} fill={color} opacity={0.95} />
      </g>
      <text x={label.x} y={label.y} transform={label.transform} fill={color} {...PIT_MARKER_LABEL_PROPS}>
        {`${inPit ? "REJOIN" : "PIT"} P${position}`}
      </text>
    </g>
  );
});