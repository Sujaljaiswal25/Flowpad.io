"use client";

import { useEffect, useRef, useState } from "react";
import { createThrottle } from "@/shared/lib/throttle";
import type { Throttle } from "@/shared/lib/throttle";
import { MIXED } from "../lib/style";
import { PanelSection } from "./PanelSection";
import styles from "./StylePanel.module.css";

const OPACITY_COMMIT_INTERVAL_MS = 50;

/**
 * Opacity slider: commits at most every 50 ms while it moves, and once more at the end of
 * the change (pointer release, pointercancel, blur or a keyboard change). One change is one
 * undo step: its commits run inside a history group.
 */
export function OpacitySlider({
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
  const showMixed = mixed && local === null;

  return (
    <PanelSection
      title="Opacity"
      aside={
        showMixed ? (
          <span className={styles.mixed}>Mixed</span>
        ) : (
          <span className={styles.value}>{shown}%</span>
        )
      }
    >
      <input
        className={styles.slider}
        type="range"
        min={0}
        max={100}
        step={1}
        value={shown}
        aria-label="Opacity"
        aria-valuetext={showMixed ? "Mixed" : `${shown}%`}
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
    </PanelSection>
  );
}
