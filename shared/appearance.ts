export const fonts = ["Segoe UI", "Inter", "Atkinson Hyperlegible Next", "IBM Plex Mono"] as const;

export interface Appearance {
  background: string;
  accent: string;
  font: typeof fonts[number];
  size: number;
}

export const defaultAppearance: Appearance = {
  background: "#191919", accent: "#7296b9", font: "Segoe UI", size: 16,
};

export function validAppearance(value: unknown): value is Appearance {
  if (!value || typeof value !== "object") return false;
  const a = value as Appearance;
  const color = (v: unknown) => typeof v === "string" && /^#[a-f0-9]{6}$/i.test(v);
  return color(a.background) && color(a.accent) && fonts.includes(a.font)
    && Number.isInteger(a.size) && a.size >= 14 && a.size <= 20;
}
