"use client";

import type { StylePatch } from "@repo/common";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Group,
  PanelLeftClose,
  Palette,
  Trash2,
  Ungroup,
  X,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { IconButton } from "@/shared/ui/IconButton";
import { useCompactLayout } from "@/shared/ui/lib/use-media-query";
import { SegmentedControl } from "@/shared/ui/SegmentedControl";
import type { SegmentOption } from "@/shared/ui/SegmentedControl";
import { useSheetEscape } from "../hooks/use-sheet-escape";
import { shortcutKeysFor } from "../lib/shortcuts";
import type { ShortcutAction } from "../lib/shortcuts";
import { MIXED, arrowheadForChoice, roundnessForCorner } from "../lib/style";
import {
  ARROWHEADS,
  CORNERS,
  FILL_COLORS,
  FONT_FAMILIES,
  FONT_SIZES,
  STROKE_COLORS,
  STROKE_STYLES,
  STROKE_WIDTHS,
  TEXT_ALIGNS,
} from "../lib/style-options";
import type { StyleOption } from "../lib/style-options";
import { stylePanelView } from "../lib/style-panel-view";
import type { StylePanelView } from "../lib/style-panel-view";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import { ColorField } from "./ColorField";
import { OpacitySlider } from "./OpacitySlider";
import { PanelField, PanelSection } from "./PanelSection";
import { AlignIcon, ArrowheadIcon, CornerIcon, LineIcon } from "./style-icons";
import styles from "./StylePanel.module.css";

/**
 * Style panel (PRD ED-15, ED-16; LLD 7.2): a floating card on the left. With a selection,
 * changes go to every selected element in one commit and to currentStyle; with only a draw
 * tool active, to currentStyle. Fields show only where they apply; differing values show
 * as "Mixed" with nothing checked.
 *
 * Mounted by EditorBody for as long as the user can edit, also while it shows nothing, so
 * the collapsed flag and the sheet flag (memory only) survive selection and tool changes.
 *
 * Under 768 px (U6.6) the same sections are a bottom sheet instead of the left card, opened by
 * one button above the toolbar. It closes when the selection is lost (nothing left to style),
 * on Escape and with its Close button; the canvas stays usable while it is open (no scrim).
 */
export function StylePanel() {
  const compact = useCompactLayout();
  const [collapsed, setCollapsed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const bodyId = useId();
  // Flat primitives compared shallowly: a move commit with no style change re-renders nothing.
  const view = useEditorStore(useShallow(stylePanelView));
  if (view.mode === null) {
    // Nothing to style any more: an open sheet closes and stays closed.
    if (sheetOpen) setSheetOpen(false);
    return null;
  }
  if (compact) return <StyleSheet view={view} open={sheetOpen} onOpenChange={setSheetOpen} />;

  return (
    <aside
      className={collapsed ? `${styles.panel} ${styles.collapsed}` : styles.panel}
      aria-label="Style"
      data-ui-overlay=""
    >
      <div className={styles.header}>
        {/* The same button in both states, so keyboard focus stays on it. */}
        <IconButton
          aria-label={collapsed ? "Show style panel" : "Hide style panel"}
          aria-expanded={!collapsed}
          aria-controls={collapsed ? undefined : bodyId}
          icon={collapsed ? <Palette size={18} /> : <PanelLeftClose size={16} />}
          size="sm"
          tooltip
          tooltipPlacement="bottom"
          keepCanvasFocus
          onClick={() => setCollapsed((value) => !value)}
        />
        {!collapsed && <h2 className={styles.heading}>Style</h2>}
      </div>
      {!collapsed && (
        <div id={bodyId} className={styles.body}>
          <StyleSections view={view} />
          {view.mode === "selection" && <SelectionActions view={view} />}
        </div>
      )}
    </aside>
  );
}

/** The phone version of the panel: a button, and a bottom sheet while it is open. */
function StyleSheet({
  view,
  open,
  onOpenChange,
}: {
  view: StylePanelView;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const triggerId = `${id}-open`;
  const closeId = `${id}-close`;
  const bodyId = `${id}-body`;
  /** Keyboard use moves focus into the sheet and back to the button; a mouse never does. */
  const byKeyboard = useRef(false);
  const wasOpen = useRef(false);
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useSheetEscape(open, close);

  useEffect(() => {
    if (open && byKeyboard.current) document.getElementById(closeId)?.focus();
    if (!open && wasOpen.current && byKeyboard.current) {
      byKeyboard.current = false;
      document.getElementById(triggerId)?.focus();
    }
    wasOpen.current = open;
  }, [open, closeId, triggerId]);

  if (!open) {
    return (
      <IconButton
        id={triggerId}
        className={styles.sheetButton}
        aria-label="Show style panel"
        aria-expanded={false}
        aria-controls={bodyId}
        icon={<Palette size={20} />}
        keepCanvasFocus
        onClick={(event) => {
          byKeyboard.current = event.detail === 0;
          onOpenChange(true);
        }}
      />
    );
  }
  return (
    <aside className={styles.sheet} aria-label="Style" data-ui-overlay="">
      <div className={styles.sheetHeader}>
        <h2 className={styles.heading}>Style</h2>
        <IconButton
          id={closeId}
          className={styles.sheetClose}
          aria-label="Hide style panel"
          aria-expanded
          aria-controls={bodyId}
          icon={<X size={20} />}
          keepCanvasFocus
          onClick={close}
        />
      </div>
      <div id={bodyId} className={styles.sheetBody}>
        <StyleSections view={view} />
        {view.mode === "selection" && <SelectionActions view={view} />}
      </div>
    </aside>
  );
}

const mixedOrValue = <T,>(value: T | typeof MIXED | undefined): T | null =>
  value === MIXED || value === undefined ? null : value;

/** Options for a SegmentedControl (string values); numbers go through String(). */
function segments<T extends string | number>(
  options: readonly StyleOption<T>[],
  icon?: (value: T) => ReactNode,
  iconOnly = false,
): SegmentOption<string>[] {
  return options.map((option) => ({
    value: String(option.value),
    label: option.label,
    ...(icon ? { icon: icon(option.value), iconOnly } : {}),
  }));
}

function fromSegment<T extends string | number>(options: readonly StyleOption<T>[], value: string) {
  return options.find((option) => String(option.value) === value)?.value;
}

function StyleSections({ view }: { view: StylePanelView }) {
  const store = useEditorStoreApi();
  const apply = (patch: StylePatch) => store.getState().applyStylePatch(patch);
  const fields = new Set(view.fields.split(","));
  const showText = fields.has("fontFamily") || fields.has("fontSize") || fields.has("textAlign");

  const segmented = <T extends string | number>(
    label: string,
    options: readonly StyleOption<T>[],
    value: T | typeof MIXED | undefined,
    onPick: (value: T) => void,
    icon?: (value: T) => ReactNode,
    iconOnly = false,
  ) => {
    const current = mixedOrValue(value);
    return (
      <SegmentedControl
        label={label}
        size="sm"
        keepCanvasFocus
        className={styles.segmented}
        options={segments(options, icon, iconOnly)}
        value={current === null ? null : String(current)}
        onChange={(next) => {
          const picked = fromSegment(options, next);
          if (picked !== undefined) onPick(picked);
        }}
      />
    );
  };

  return (
    <>
      {fields.has("strokeColor") && (
        <PanelSection title="Stroke" mixed={view.strokeColor === MIXED}>
          <ColorField
            field="strokeColor"
            label="Stroke color"
            options={STROKE_COLORS}
            value={view.strokeColor}
            onPick={(strokeColor) => apply({ strokeColor })}
          />
        </PanelSection>
      )}
      {fields.has("fillColor") && (
        <PanelSection title="Background" mixed={view.fillColor === MIXED}>
          <ColorField
            field="fillColor"
            label="Background color"
            options={FILL_COLORS}
            value={view.fillColor}
            onPick={(fillColor) => apply({ fillColor })}
          />
        </PanelSection>
      )}
      {fields.has("strokeWidth") && (
        <PanelSection title="Stroke width" mixed={view.strokeWidth === MIXED}>
          {segmented(
            "Stroke width",
            STROKE_WIDTHS,
            view.strokeWidth,
            (strokeWidth) => apply({ strokeWidth }),
            (width) => (
              <LineIcon width={width} />
            ),
            true,
          )}
        </PanelSection>
      )}
      {fields.has("strokeStyle") && (
        <PanelSection title="Stroke style" mixed={view.strokeStyle === MIXED}>
          {segmented(
            "Stroke style",
            STROKE_STYLES,
            view.strokeStyle,
            (strokeStyle) => apply({ strokeStyle }),
            (dash) => (
              <LineIcon width={2} dash={dash} />
            ),
            true,
          )}
        </PanelSection>
      )}
      {fields.has("roundness") && (
        <PanelSection title="Corners" mixed={view.roundness === MIXED}>
          {segmented(
            "Corners",
            CORNERS,
            view.roundness,
            (corner) => apply({ roundness: roundnessForCorner(corner) }),
            (corner) => (
              <CornerIcon corner={corner} />
            ),
            true,
          )}
        </PanelSection>
      )}
      {(fields.has("startArrowhead") || fields.has("endArrowhead")) && (
        <PanelSection title="Arrowheads">
          <PanelField label="Start" mixed={view.startArrowhead === MIXED}>
            {segmented(
              "Start arrowhead",
              ARROWHEADS,
              view.startArrowhead,
              (head) => apply({ startArrowhead: arrowheadForChoice(head) }),
              (head) => (
                <ArrowheadIcon head={head} side="start" />
              ),
              true,
            )}
          </PanelField>
          <PanelField label="End" mixed={view.endArrowhead === MIXED}>
            {segmented(
              "End arrowhead",
              ARROWHEADS,
              view.endArrowhead,
              (head) => apply({ endArrowhead: arrowheadForChoice(head) }),
              (head) => (
                <ArrowheadIcon head={head} side="end" />
              ),
              true,
            )}
          </PanelField>
        </PanelSection>
      )}
      {fields.has("opacity") && (
        <OpacitySlider
          value={view.opacity}
          onChange={(opacity) => apply({ opacity })}
          onBegin={() => store.getState().beginHistoryGroup()}
          onEnd={() => store.getState().endHistoryGroup()}
        />
      )}
      {showText && (
        <PanelSection title="Text">
          {fields.has("fontFamily") && (
            <PanelField label="Font" mixed={view.fontFamily === MIXED}>
              {segmented("Font family", FONT_FAMILIES, view.fontFamily, (fontFamily) =>
                apply({ fontFamily }),
              )}
            </PanelField>
          )}
          {fields.has("fontSize") && (
            <PanelField label="Size" mixed={view.fontSize === MIXED}>
              {segmented("Font size", FONT_SIZES, view.fontSize, (fontSize) => apply({ fontSize }))}
            </PanelField>
          )}
          {fields.has("textAlign") && (
            <PanelField label="Align" mixed={view.textAlign === MIXED}>
              {segmented(
                "Text align",
                TEXT_ALIGNS,
                view.textAlign,
                (textAlign) => apply({ textAlign }),
                (align) => (
                  <AlignIcon align={align} />
                ),
                true,
              )}
            </PanelField>
          )}
        </PanelSection>
      )}
    </>
  );
}

interface ActionButton {
  label: string;
  icon: ReactNode;
  action: ShortcutAction;
  disabled?: boolean;
  run: () => void;
}

/** Layers and Actions: the same store actions the shortcuts call. */
function SelectionActions({ view }: { view: StylePanelView }) {
  const store = useEditorStoreApi();
  const state = () => store.getState();
  const layers: ActionButton[] = [
    {
      label: "Bring to front",
      icon: <ArrowUpToLine size={16} />,
      action: { type: "order", placement: "front" },
      run: () => state().reorderSelected("front"),
    },
    {
      label: "Bring forward",
      icon: <ArrowUp size={16} />,
      action: { type: "order", placement: "forward" },
      run: () => state().reorderSelected("forward"),
    },
    {
      label: "Send backward",
      icon: <ArrowDown size={16} />,
      action: { type: "order", placement: "backward" },
      run: () => state().reorderSelected("backward"),
    },
    {
      label: "Send to back",
      icon: <ArrowDownToLine size={16} />,
      action: { type: "order", placement: "back" },
      run: () => state().reorderSelected("back"),
    },
  ];
  const actions: ActionButton[] = [
    {
      label: "Duplicate",
      icon: <Copy size={16} />,
      action: { type: "duplicate" },
      run: () => state().duplicateSelected(),
    },
    {
      label: "Delete",
      icon: <Trash2 size={16} />,
      action: { type: "delete" },
      // deleteSelected checks move, transform, point and text edits; the shortcut also
      // refuses during a draft or erase, so the button refuses whenever the store is busy.
      run: () => {
        if (!state().isBusy()) state().deleteSelected();
      },
    },
    {
      label: "Group",
      icon: <Group size={16} />,
      action: { type: "group" },
      disabled: !view.canGroup,
      run: () => state().groupSelected(),
    },
    {
      label: "Ungroup",
      icon: <Ungroup size={16} />,
      action: { type: "ungroup" },
      disabled: !view.canUngroup,
      run: () => state().ungroupSelected(),
    },
  ];
  return (
    <>
      <PanelSection title="Layers">
        <ActionRow buttons={layers} />
      </PanelSection>
      <PanelSection title="Actions">
        <ActionRow buttons={actions} />
      </PanelSection>
    </>
  );
}

function ActionRow({ buttons }: { buttons: ActionButton[] }) {
  return (
    <div className={styles.actions}>
      {buttons.map((button) => {
        const keys = shortcutKeysFor(button.action);
        return (
          <IconButton
            key={button.label}
            aria-label={button.label}
            icon={button.icon}
            size="sm"
            variant="secondary"
            tooltip
            shortcut={keys.length > 0 ? keys : undefined}
            keepCanvasFocus
            disabled={button.disabled}
            onClick={button.run}
          />
        );
      })}
    </div>
  );
}
