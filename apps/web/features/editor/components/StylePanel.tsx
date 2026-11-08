"use client";

import type { CanvasElement, StylePatch } from "@repo/common";
import { useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { MIXED, getCommonStyle, styleTarget, visibleFields } from "../lib/style";
import type { CommonStyle } from "../lib/style";
import {
  FILL_COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  STROKE_COLORS,
  STROKE_STYLES,
  STROKE_WIDTHS,
  TEXT_ALIGNS,
} from "../lib/style-options";
import type { StyleOption } from "../lib/style-options";
import { createThrottle } from "@/shared/lib/throttle";
import type { Throttle } from "@/shared/lib/throttle";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import { themeColor } from "../lib/theme-color";
import { useTheme } from "@/shared/ui/ThemeProvider";
import styles from "./StylePanel.module.css";

/**
 * Style panel (PRD ED-15, ED-16). With a selection, changes go to every selected element in
 * one commit and to currentStyle; with only a draw tool active, to currentStyle. Fields show
 * only where they apply; differing values show as "Mixed".
 */
export function StylePanel() {
  const store = useEditorStoreApi();
  const tool = useEditorStore((state) => state.tool);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const elements = useEditorStore((state) => state.elements);
  const currentStyle = useEditorStore((state) => state.currentStyle);

  const target = useMemo(
    () => styleTarget({ tool, selectedIds, elements }),
    [tool, selectedIds, elements],
  );
  const values: CommonStyle = useMemo(() => {
    if (target?.mode !== "selection") return currentStyle;
    const selected: CanvasElement[] = [];
    for (const id of selectedIds) {
      const element = elements.get(id);
      if (element && !element.isDeleted) selected.push(element);
    }
    return getCommonStyle(selected);
  }, [target, currentStyle, selectedIds, elements]);

  if (!target) return null;
  const fields = visibleFields(target);
  const apply = (patch: StylePatch) => store.getState().applyStylePatch(patch);

  return (
    <aside className={styles.panel} aria-label="Style" data-ui-overlay="">
      {fields.has("strokeColor") && (
        <Section label="Stroke" mixed={values.strokeColor === MIXED}>
          <Choices
            label="Stroke color"
            options={STROKE_COLORS}
            value={values.strokeColor}
            onPick={(strokeColor) => apply({ strokeColor })}
            render={(option) => <Swatch color={option.value} />}
          />
        </Section>
      )}
      {fields.has("fillColor") && (
        <Section label="Fill" mixed={values.fillColor === MIXED}>
          <Choices
            label="Fill color"
            options={FILL_COLORS}
            value={values.fillColor}
            onPick={(fillColor) => apply({ fillColor })}
            render={(option) => <Swatch color={option.value} />}
          />
        </Section>
      )}
      {fields.has("strokeWidth") && (
        <Section label="Stroke width" mixed={values.strokeWidth === MIXED}>
          <Choices
            label="Stroke width"
            options={STROKE_WIDTHS}
            value={values.strokeWidth}
            onPick={(strokeWidth) => apply({ strokeWidth })}
            render={(option) => <LineIcon width={option.value} />}
          />
        </Section>
      )}
      {fields.has("strokeStyle") && (
        <Section label="Stroke style" mixed={values.strokeStyle === MIXED}>
          <Choices
            label="Stroke style"
            options={STROKE_STYLES}
            value={values.strokeStyle}
            onPick={(strokeStyle) => apply({ strokeStyle })}
            render={(option) => <LineIcon width={2} dash={option.value} />}
          />
        </Section>
      )}
      {fields.has("opacity") && (
        <OpacitySlider
          value={values.opacity}
          onChange={(opacity) => apply({ opacity })}
          onBegin={() => store.getState().beginHistoryGroup()}
          onEnd={() => store.getState().endHistoryGroup()}
        />
      )}
      {fields.has("fontFamily") && (
        <Section label="Font family" mixed={values.fontFamily === MIXED}>
          <Choices
            label="Font family"
            options={FONT_FAMILIES}
            value={values.fontFamily}
            onPick={(fontFamily) => apply({ fontFamily })}
            render={(option) => <span style={{ fontFamily: option.value }}>{option.label}</span>}
          />
        </Section>
      )}
      {fields.has("fontSize") && (
        <Section label="Font size" mixed={values.fontSize === MIXED}>
          <Choices
            label="Font size"
            options={FONT_SIZES}
            value={values.fontSize}
            onPick={(fontSize) => apply({ fontSize })}
            render={(option) => option.label}
          />
        </Section>
      )}
      {fields.has("textAlign") && (
        <Section label="Text align" mixed={values.textAlign === MIXED}>
          <Choices
            label="Text align"
            options={TEXT_ALIGNS}
            value={values.textAlign}
            onPick={(textAlign) => apply({ textAlign })}
            render={(option) => <AlignIcon align={option.value} />}
          />
        </Section>
      )}
    </aside>
  );
}

function Section({
  label,
  mixed,
  children,
}: {
  label: string;
  mixed: boolean;
  children: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <h3 className={styles.label}>
        {label}
        {mixed && <span className={styles.mixed}>Mixed</span>}
      </h3>
      {children}
    </section>
  );
}

// A mouse click must not leave focus on the button: Space (pan) and tool shortcuts keep
// working. Keyboard users can still Tab to the buttons and press Enter.
function keepFocusOff(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}

function Choices<T extends string | number>({
  label,
  options,
  value,
  onPick,
  render,
}: {
  label: string;
  options: readonly StyleOption<T>[];
  value: unknown;
  onPick: (value: T) => void;
  render: (option: StyleOption<T>) => ReactNode;
}) {
  return (
    <div className={styles.choices} role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const checked = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={`${label}: ${option.label}`}
            title={option.label}
            data-value={String(option.value)}
            className={styles.choice}
            onMouseDown={keepFocusOff}
            onClick={() => onPick(option.value)}
          >
            {render(option)}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Shows the color as it will be DRAWN in the current theme (rule U2); the option value, the
 * stored color and the "checked" comparison stay the original.
 */
function Swatch({ color }: { color: string }) {
  const { resolved } = useTheme();
  return (
    <span
      className={color === "transparent" ? `${styles.swatch} ${styles.transparent}` : styles.swatch}
      style={color === "transparent" ? undefined : { background: themeColor(color, resolved) }}
    />
  );
}

function LineIcon({ width, dash = "solid" }: { width: number; dash?: string }) {
  const dasharray = dash === "dashed" ? "5 3" : dash === "dotted" ? "1 3" : undefined;
  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
      <line
        x1="3"
        y1="8"
        x2="21"
        y2="8"
        stroke="currentColor"
        strokeWidth={width}
        strokeDasharray={dasharray}
        strokeLinecap="round"
      />
    </svg>
  );
}

function AlignIcon({ align }: { align: "left" | "center" | "right" }) {
  const lines = [16, 10, 14];
  const x = (w: number) => (align === "left" ? 4 : align === "right" ? 20 - w : 12 - w / 2);
  return (
    <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
      {lines.map((w, i) => (
        <line
          key={i}
          x1={x(w)}
          x2={x(w) + w}
          y1={3 + i * 5}
          y2={3 + i * 5}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

const OPACITY_COMMIT_INTERVAL_MS = 50;

/**
 * Opacity slider: commits at most every 50 ms while it moves, and once more at the end of
 * the change (pointer release, pointercancel, blur or a keyboard change). One change is one
 * undo step: its commits run inside a history group.
 */
function OpacitySlider({
  value,
  onChange,
  onBegin,
  onEnd,
}: {
  value: number | typeof MIXED | undefined;
  onChange: (opacity: number) => void;
  onBegin: () => void;
  onEnd: () => void;
}) {
  const grouping = useRef(false);
  const onEndRef = useRef(onEnd);
  useEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);
  const [local, setLocal] = useState<number | null>(null);
  const pending = useRef<number | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Created on first use, in event handlers only (refs are never read during render).
  const throttleRef = useRef<Throttle | null>(null);
  const throttle = () =>
    (throttleRef.current ??= createThrottle(() => {
      if (pending.current !== null) onChangeRef.current(pending.current);
    }, OPACITY_COMMIT_INTERVAL_MS));
  useEffect(() => {
    // Unmounting mid-drag (e.g. the selection changed) still commits the last value and
    // closes the undo step.
    return () => {
      throttleRef.current?.flush();
      if (grouping.current) onEndRef.current();
    };
  }, []);

  const finish = () => {
    throttle().flush();
    pending.current = null;
    setLocal(null);
    if (grouping.current) {
      grouping.current = false;
      onEnd();
    }
  };

  const mixed = value === MIXED;
  const shown = local ?? (typeof value === "number" ? value : 100);

  return (
    <section className={styles.section}>
      <h3 className={styles.label}>
        Opacity
        {mixed && local === null ? (
          <span className={styles.mixed}>Mixed</span>
        ) : (
          <span className={styles.value}>{shown}</span>
        )}
      </h3>
      <input
        className={styles.slider}
        type="range"
        min={0}
        max={100}
        step={1}
        value={shown}
        aria-label="Opacity"
        aria-valuetext={mixed && local === null ? "Mixed" : `${shown}%`}
        onChange={(event) => {
          const next = Number(event.target.value);
          setLocal(next);
          pending.current = next;
          if (!grouping.current) {
            grouping.current = true;
            onBegin();
          }
          throttle().call();
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onBlur={finish}
        onKeyUp={finish}
      />
    </section>
  );
}
