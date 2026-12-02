import type { CSSProperties } from "react";

/** Black or white, whichever reads better on the given hex background (WCAG relative luminance). */
export function readableForeground(hex: string) {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  // Contrast against white vs. black; pick the higher
  return (1.05 / (luminance + 0.05)) >= ((luminance + 0.05) / 0.05) ? "#ffffff" : "#111111";
}

/** CSS variable overrides that re-theme the workspace with the org's colour. */
export function orgThemeStyle(brandColor: string | null): CSSProperties | undefined {
  if (!brandColor || !/^#[0-9a-fA-F]{6}$/.test(brandColor)) return undefined;
  const fg = readableForeground(brandColor);
  return {
    "--primary": brandColor,
    "--primary-foreground": fg,
    "--accent": brandColor,
    "--accent-foreground": fg,
    "--ring": brandColor,
    "--sidebar-ring": brandColor,
  } as CSSProperties;
}
