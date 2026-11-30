import { useCallback, useRef, useState } from "react";
import { MAP_WIDGET_3D_BOTTOM_INSET } from "@/constants";

type Position = { x: number; y: number };
type Positions = Record<string, Position>;
type View = "2d" | "3d";

function storageKey(view: View, compact: boolean) {
  return `f1-replay:map-widgets:${view}:${compact ? "compact" : "desktop"}`;
}

function readPositions(key: string): Positions {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid widget layout");
    const result: Positions = {};
    for (const [id, point] of Object.entries(value)) {
      if (!point || typeof point !== "object" || !("x" in point) || !("y" in point) ||
        typeof point.x !== "number" || typeof point.y !== "number" ||
        !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
        point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) {
        throw new Error("Invalid widget position");
      }
      result[id] = { x: point.x, y: point.y };
    }
    return result;
  } catch (error) {
    console.warn("Could not read map widget layout", error);
    return {};
  }
}

export function useMapWidgetLayout(view: View, compact: boolean) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const activeDrag = useRef<string | null>(null);
  const beginDrag = useCallback((id: string) => {
    if (activeDrag.current !== null) return false;
    activeDrag.current = id;
    setDragging(true);
    return true;
  }, []);
  const endDrag = useCallback((id: string) => {
    if (activeDrag.current !== id) return;
    activeDrag.current = null;
    setDragging(false);
  }, []);
  const [layouts, setLayouts] = useState(() => ({
    desktop: readPositions(storageKey(view, false)),
    compact: readPositions(storageKey(view, true)),
  }));
  const size = compact ? "compact" : "desktop";
  const positions = layouts[size];
  const update = useCallback((next: Positions) => {
    setLayouts((previous) => ({ ...previous, [size]: next }));
    try {
      localStorage.setItem(storageKey(view, compact), JSON.stringify(next));
    } catch (error) {
      console.warn("Could not save map widget layout", error);
    }
  }, [compact, size, view]);
  const setPosition = useCallback((id: string, position: Position) => {
    update({ ...positions, [id]: position });
  }, [positions, update]);
  const reset = useCallback(() => update({}), [update]);
  return { rootRef, dragging, beginDrag, endDrag, positions, setPosition, reset, bottomInset: view === "3d" ? MAP_WIDGET_3D_BOTTOM_INSET : 0 };
}

export type MapWidgetLayout = ReturnType<typeof useMapWidgetLayout>;
