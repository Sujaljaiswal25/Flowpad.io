"use client";

import { readableTextColor } from "@repo/common";
import Konva from "konva";
import { memo, useEffect, useMemo, useRef } from "react";
import { Group, Label, Layer, Line, Tag, Text } from "react-konva";
import { CURSOR_FADE_MS, clampCursorPoint } from "../lib/cursor-expiry";
import { cursorLabel } from "../lib/cursor-label";
import { createCursorSweeper } from "../lib/cursor-sweeper";
import { viewBounds } from "../lib/culling";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import { getCanvasTheme } from "@/shared/theme";
import { useRenderTheme } from "../lib/render-theme";
import type { Size } from "../hooks/use-container-size";

/** The arrow, tip at (0, 0), in screen px. */
const ARROW_POINTS = [0, 0, 0, 17, 4.5, 13, 7.5, 20, 10.5, 18.8, 7.6, 12, 13, 12];
const LABEL_FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Other users' pointers (PRD COL-4) in the overlay layer, which never listens. Each cursor
 * is drawn at its scene point but scaled by 1 / zoom, so it keeps its size on screen. Only
 * users present in the room and inside the view are drawn (no edge indicators). Cursor
 * traffic only touches `remoteCursors`, so the scene layer never re-renders for it.
 */
export function RemoteCursors({ size }: { size: Size }) {
  const store = useEditorStoreApi();
  const cursors = useEditorStore((state) => state.remoteCursors);
  const collaborators = useEditorStore((state) => state.collaborators);
  const viewport = useEditorStore((state) => state.viewport);
  const outline = getCanvasTheme(useRenderTheme()).cursorOutline;

  // Fades and removes silent cursors; the interval runs only while cursors exist.
  useEffect(() => createCursorSweeper(store).dispose, [store]);

  const bounds = useMemo(() => viewBounds(viewport, size, 0), [viewport, size]);
  const inverse = 1 / viewport.scale;

  return (
    <Layer name="overlay" listening={false}>
      {[...cursors].map(([userId, cursor]) => {
        const user = collaborators.get(userId);
        if (!user) return null;
        const { x, y } = clampCursorPoint(cursor);
        if (x < bounds.minX || x > bounds.maxX || y < bounds.minY || y > bounds.maxY) return null;
        return (
          <RemoteCursor
            key={userId}
            x={x}
            y={y}
            scale={inverse}
            color={user.color}
            name={user.name}
            stale={cursor.stale}
            outline={outline}
          />
        );
      })}
    </Layer>
  );
}

interface RemoteCursorProps {
  x: number;
  y: number;
  scale: number;
  color: string;
  name: string;
  stale: boolean;
  /** Outline from the render theme; the user's color itself is never mapped. */
  outline: string;
}

/** No smoothing: the cursor jumps to each received point. */
const RemoteCursor = memo(function RemoteCursor({
  x,
  y,
  scale,
  color,
  name,
  stale,
  outline,
}: RemoteCursorProps) {
  const ref = useRef<Konva.Group>(null);
  const label = useMemo(() => cursorLabel(name), [name]);
  const textColor = useMemo(() => readableTextColor(color), [color]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (!stale) {
      node.opacity(1);
      return;
    }
    if (prefersReducedMotion()) {
      node.opacity(0);
      return;
    }
    const tween = new Konva.Tween({ node, opacity: 0, duration: CURSOR_FADE_MS / 1000 });
    tween.play();
    return () => tween.destroy();
  }, [stale]);

  return (
    <Group ref={ref} x={x} y={y} scaleX={scale} scaleY={scale}>
      <Line
        points={ARROW_POINTS}
        closed
        fill={color}
        stroke={outline}
        strokeWidth={1.5}
        lineJoin="round"
        perfectDrawEnabled={false}
      />
      <Label x={12} y={20}>
        <Tag fill={color} cornerRadius={4} />
        <Text
          text={label}
          fontFamily={LABEL_FONT}
          fontSize={12}
          padding={4}
          fill={textColor}
          wrap="none"
        />
      </Label>
    </Group>
  );
});
