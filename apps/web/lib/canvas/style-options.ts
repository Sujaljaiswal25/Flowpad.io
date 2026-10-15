// Every choice the style panel offers, in one place (PRD ED-15, ED-16).

export interface StyleOption<T> {
  value: T;
  label: string;
}

export const STROKE_COLORS: readonly StyleOption<string>[] = [
  { value: "#1e1e1e", label: "Black" },
  { value: "#e03131", label: "Red" },
  { value: "#2f9e44", label: "Green" },
  { value: "#1971c2", label: "Blue" },
  { value: "#f08c00", label: "Orange" },
  { value: "#9c36b5", label: "Violet" },
  { value: "#0c8599", label: "Teal" },
  { value: "#c2255c", label: "Pink" },
  { value: "#868e96", label: "Gray" },
  { value: "#ffffff", label: "White" },
];

export const FILL_COLORS: readonly StyleOption<string>[] = [
  { value: "transparent", label: "Transparent" },
  { value: "#ffc9c9", label: "Light red" },
  { value: "#b2f2bb", label: "Light green" },
  { value: "#a5d8ff", label: "Light blue" },
  { value: "#ffec99", label: "Light yellow" },
  { value: "#eebefa", label: "Light violet" },
  { value: "#99e9f2", label: "Light teal" },
  { value: "#ffd8a8", label: "Light orange" },
  { value: "#e9ecef", label: "Light gray" },
  { value: "#1e1e1e", label: "Black" },
];

export const STROKE_WIDTHS: readonly StyleOption<number>[] = [
  { value: 1, label: "Thin" },
  { value: 2, label: "Medium" },
  { value: 4, label: "Thick" },
];

export const STROKE_STYLES: readonly StyleOption<"solid" | "dashed" | "dotted">[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];

export const FONT_SIZES: readonly StyleOption<number>[] = [
  { value: 16, label: "S" },
  { value: 20, label: "M" },
  { value: 28, label: "L" },
  { value: 36, label: "XL" },
];

export const FONT_FAMILIES: readonly StyleOption<string>[] = [
  { value: "Inter, system-ui, sans-serif", label: "Sans" },
  { value: "Georgia, 'Times New Roman', serif", label: "Serif" },
  { value: "ui-monospace, 'Cascadia Code', Menlo, monospace", label: "Mono" },
];

export const TEXT_ALIGNS: readonly StyleOption<"left" | "center" | "right">[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];
