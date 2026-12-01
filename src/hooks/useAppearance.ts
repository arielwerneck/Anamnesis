import { useEffect, useState } from "react";
import { defaultAppearance, type Appearance } from "@shared/appearance";

// Relative luminance of an sRGB color.
function luminance(hex: string) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

export function useAppearance(value: Appearance = defaultAppearance) {
  const [fontError, setFontError] = useState(false);
  useEffect(() => {
    const style = document.documentElement.style;
    const light = luminance(value.background) > 0.179;
    const ink = light ? "#101010" : "#ffffff";
    const mix = (a: string, b: string, percent: number) => `color-mix(in srgb, ${a} ${percent}%, ${b})`;
    const surface = (percent: number) => mix(value.background, ink, percent);
    const values: Record<string, string> = {
      "--bg-canvas": value.background, "--bg-surface": surface(97),
      "--bg-elevated": surface(93), "--bg-hover": surface(87),
      "--border-subtle": surface(85), "--border-strong": surface(72),
      "--text-primary": ink, "--text-secondary": surface(18), "--text-muted": surface(29),
      "--color-sky-200": mix(value.accent, ink, 52), "--color-sky-300": mix(value.accent, ink, 65),
      "--color-sky-400": mix(value.accent, ink, 85), "--color-sky-500": value.accent,
      "--color-sky-600": mix(value.accent, "#000", 62),
    };
    for (const [key, v] of Object.entries(values)) style.setProperty(key, v);
    document.documentElement.dataset.scheme = light ? "light" : "dark";
    style.colorScheme = light ? "light" : "dark";
    style.fontSize = value.size + "px";
  }, [value.background, value.accent, value.size]);
  useEffect(() => {
    const root = document.documentElement;
    root.style.removeProperty("--ui-font");
    setFontError(false);
    if (value.font === "Segoe UI") return;
    const link = document.createElement("link");
    let active = true;
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(value.font) + ":wght@400;500;600;700&display=swap";
    link.onload = async () => {
      try {
        const faces = await document.fonts.load(`16px "${value.font}"`);
        if (!faces.length) throw new Error();
        if (active) root.style.setProperty("--ui-font", `"${value.font}"`);
      } catch { if (active) setFontError(true); }
    };
    link.onerror = () => { if (active) setFontError(true); };
    document.head.append(link);
    return () => { active = false; link.remove(); };
  }, [value.font]);
  return fontError;
}
