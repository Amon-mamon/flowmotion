/**
 * Landing 3D palette (design.md "Landing 3D redesign" item 1). WebGL cannot
 * read CSS variables, so these hex values mirror the `--fm-*` tokens in
 * `src/app/globals.css` exactly; a test fails if they drift. No 3D import:
 * safe for the server render and the static fallback.
 */
export const PALETTE = {
  background: "#0a0a0a",
  surface: "#141414",
  surface2: "#1c1c1c",
  border: "#2a2a2a",
  accent: "#ff6b6b",
  accentStrong: "#ff8a8a",
  muted: "#a3a3a3",
} as const;

/** Which `--fm-*` token each palette entry mirrors (used by the palette test). */
export const PALETTE_TOKENS: Record<keyof typeof PALETTE, string> = {
  background: "--fm-background",
  surface: "--fm-surface",
  surface2: "--fm-surface-2",
  border: "--fm-border",
  accent: "--fm-accent",
  accentStrong: "--fm-accent-strong",
  muted: "--fm-muted",
};
