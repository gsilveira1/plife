/**
 * Colors of the browser UI (`<meta name="theme-color">`) for each area and theme.
 * The meta tag cannot read CSS variables, so these values mirror `tokens.css`.
 * `themeColor.test.ts` makes sure that they stay equal to the tokens.
 */
export type ThemeArea = 'trainer' | 'admin' | 'client';

/** `--hue-primary` of each area in `tokens.css`. */
export const AREA_HUE: Record<ThemeArea, number> = { trainer: 214, admin: 276, client: 168 };

/** Light theme: the `--primary` color of the area. Dark theme: the `--surface` color. */
export function themeColorFor(area: ThemeArea, theme: 'light' | 'dark'): string {
  return theme === 'light' ? `hsl(${AREA_HUE[area]} 70% 26%)` : 'hsl(220 18% 9%)';
}
