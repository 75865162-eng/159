"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

const MIN_COLUMN_WIDTH = 40;
const MAX_COLUMN_WIDTH = 640;

type DragState = {
  pointerId: number;
  index: number;
  startX: number;
  startWidth: number;
};

function loadStoredWidths(storageKey: string, expectedLength: number): number[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== expectedLength) return null;
    const valid = parsed.every(
      (width) => typeof width === "number" && Number.isFinite(width) && width >= MIN_COLUMN_WIDTH && width <= MAX_COLUMN_WIDTH,
    );
    return valid ? (parsed as number[]) : null;
  } catch {
    return null;
  }
}

/**
 * Browser-local, per-table column widths. Defaults are applied first, then any
 * widths saved by this browser are restored. Nothing is written to the server.
 * When the column count changes (e.g. toggling optional columns), widths fall
 * back to the supplied defaults for that layout.
 */
export function useResizableColumns(storageKey: string, defaults: number[]) {
  const [widths, setWidths] = useState<number[]>(defaults);
  const [resizingIndex, setResizingIndex] = useState<number | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const defaultsKey = defaults.join(",");

  useEffect(() => {
    const stored = loadStoredWidths(storageKey, defaults.length);
    setWidths(stored ?? defaults);
    // defaultsKey captures dynamic column-count layouts; defaults is recreated each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, defaults.length, defaultsKey]);

  const handlePointerDown = useCallback(
    (index: number) =>
      (event: ReactPointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragRef.current = { pointerId: event.pointerId, index, startX: event.clientX, startWidth: widths[index] };
        setResizingIndex(index);
      },
    [widths],
  );

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const delta = event.clientX - drag.startX;
    setWidths((previous) => {
      const next = [...previous];
      const width = Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, drag.startWidth + delta));
      if (next[drag.index] === width) return previous;
      next[drag.index] = width;
      return next;
    });
  }, []);

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      event.stopPropagation();
      dragRef.current = null;
      setResizingIndex(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setWidths((previous) => {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(previous));
        } catch {
          // Storage may be unavailable (private mode/quota); in-memory widths still apply.
        }
        return previous;
      });
    },
    [storageKey],
  );

  const getResizerProps = useCallback(
    (index: number, label: string) => ({
      role: "separator" as const,
      "aria-orientation": "vertical" as const,
      "aria-label": `调整${label}列宽`,
      title: `拖动调整「${label}」列宽`,
      onPointerDown: handlePointerDown(index),
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: handlePointerUp,
      className: `absolute right-0 top-0 z-20 h-full w-[6px] cursor-col-resize touch-none select-none border-r border-border/70 transition-colors ${
        resizingIndex === index ? "bg-brand/60" : "bg-transparent hover:bg-brand/40"
      }`,
    }),
    [handlePointerDown, handlePointerMove, handlePointerUp, resizingIndex],
  );

  const tableWidth = widths.reduce((total, width) => total + width, 0);

  return { widths, tableWidth, getResizerProps };
}
