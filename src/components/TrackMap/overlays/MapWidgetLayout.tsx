import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { MAP_WIDGET_DRAG_THRESHOLD_PX, MAP_WIDGET_GRID_SIZE } from "@/constants";
import type { MapWidgetLayout } from "./useMapWidgetLayout";

type Position = { x: number; y: number };

function clamp(value: number, max: number) {
  return Math.max(0, Math.min(max, value));
}

export function MapWidgetGrid({ layout }: { layout: MapWidgetLayout }) {
  if (!layout.dragging) return null;
  return (
    <div
      data-testid="map-widget-grid"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-10"
      style={{
        bottom: layout.bottomInset,
        backgroundImage: "linear-gradient(to right, rgb(var(--color-line) / 0.45) 1px, transparent 1px), linear-gradient(to bottom, rgb(var(--color-line) / 0.45) 1px, transparent 1px)",
        backgroundSize: `${MAP_WIDGET_GRID_SIZE}px ${MAP_WIDGET_GRID_SIZE}px`,
      }}
    />
  );
}

export function MapWidget({
  layout,
  id,
  label,
  children,
  className = "",
}: {
  layout: MapWidgetLayout;
  id: string;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<Position>({ x: 0, y: 0 });
  const offsetRef = useRef(offset);
  offsetRef.current = offset;
  const drag = useRef<{ pointerId: number; x: number; y: number; left: number; top: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);
  const position = layout.positions[id];
  const rootRef = layout.rootRef;
  const bottomInset = layout.bottomInset;
  const endDrag = layout.endDrag;

  useEffect(() => {
    const element = ref.current;
    const root = rootRef.current;
    if (!element || !root) return;
    const place = () => {
      const bounds = root.getBoundingClientRect();
      const widget = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height || !widget.width || !widget.height) return;
      const maxX = Math.max(0, bounds.width - widget.width);
      const maxY = Math.max(0, bounds.height - bottomInset - widget.height);
      const left = position ? bounds.left + position.x * maxX : widget.left - offsetRef.current.x;
      if (!position) {
        setOffset((old) => old.x || old.y ? { x: 0, y: 0 } : old);
        return;
      }
      const x = left - (widget.left - offsetRef.current.x);
      const y = bounds.top + position.y * maxY - (widget.top - offsetRef.current.y);
      setOffset((old) => Math.abs(old.x - x) < 0.1 && Math.abs(old.y - y) < 0.1 ? old : { x, y });
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(root);
    observer.observe(element);
    if (element.parentElement) observer.observe(element.parentElement);
    return () => observer.disconnect();
  }, [position, rootRef, bottomInset]);

  useEffect(() => () => {
    if (drag.current?.active) endDrag(id);
  }, [endDrag, id]);

  const moveTo = (left: number, top: number, snapX: boolean, snapY: boolean) => {
    const root = rootRef.current;
    const element = ref.current;
    if (!root || !element) return;
    const bounds = root.getBoundingClientRect();
    const widget = element.getBoundingClientRect();
    const maxX = Math.max(0, bounds.width - widget.width);
    const maxY = Math.max(0, bounds.height - bottomInset - widget.height);
    const x = left - bounds.left;
    const y = top - bounds.top;
    layout.setPosition(id, {
      x: maxX ? clamp(snapX ? Math.round(x / MAP_WIDGET_GRID_SIZE) * MAP_WIDGET_GRID_SIZE : x, maxX) / maxX : 0,
      y: maxY ? clamp(snapY ? Math.round(y / MAP_WIDGET_GRID_SIZE) * MAP_WIDGET_GRID_SIZE : y, maxY) / maxY : 0,
    });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !ref.current || drag.current) return;
    suppressClick.current = false;
    const target = event.target instanceof Element ? event.target : event.currentTarget;
    if (target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='slider'], [data-map-widget-scroll]")) return;
    const widget = ref.current.getBoundingClientRect();
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: widget.left, top: widget.top, active: false };
    target.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    if (!start.active) {
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < MAP_WIDGET_DRAG_THRESHOLD_PX) return;
      if (!layout.beginDrag(id)) {
        drag.current = null;
        return;
      }
      start.active = true;
    }
    event.preventDefault();
    event.stopPropagation();
    moveTo(start.left + event.clientX - start.x, start.top + event.clientY - start.y, true, true);
  };
  const finishDrag = () => {
    if (!drag.current) return;
    const active = drag.current.active;
    drag.current = null;
    if (active) {
      suppressClick.current = true;
      endDrag(id);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const directions: Record<string, Position> = {
      ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
    };
    const direction = directions[event.key];
    if (!direction || !ref.current || event.target !== event.currentTarget) return;
    event.preventDefault();
    event.stopPropagation();
    const widget = ref.current.getBoundingClientRect();
    moveTo(
      widget.left + direction.x * MAP_WIDGET_GRID_SIZE,
      widget.top + direction.y * MAP_WIDGET_GRID_SIZE,
      direction.x !== 0,
      direction.y !== 0,
    );
  };

  return (
    <div
      ref={ref}
      role="group"
      tabIndex={0}
      aria-label={`Move ${label}`}
      aria-description="Drag or use arrow keys to move this widget along the grid."
      className={`pointer-events-auto relative w-fit max-w-full touch-none select-none cursor-grab active:cursor-grabbing ${className}`}
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={finishDrag}
      onClickCapture={(event) => {
        if (suppressClick.current && event.detail !== 0) {
          event.preventDefault();
          event.stopPropagation();
        }
        suppressClick.current = false;
      }}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
