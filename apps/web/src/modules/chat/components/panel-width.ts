export const MIN_PANEL_WIDTH = 360;

// From here up the page makes way for the panel; below, the panel lies over it (globals.css).
const PAGE_MAKES_WAY_FROM = 1280;

export function widestPanel(viewport: number): number {
  return Math.min(960, viewport - (viewport >= PAGE_MAKES_WAY_FROM ? 720 : 48));
}

export function defaultPanelWidth(viewport: number): number {
  return viewport >= 1920 ? 480 : 440;
}

export function fitPanelWidth(width: number, viewport: number): number {
  return Math.max(MIN_PANEL_WIDTH, Math.min(Math.round(width), widestPanel(viewport)));
}
