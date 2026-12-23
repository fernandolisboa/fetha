// The spotlight reaches 4px past its target.
const GAP = 8;
// The card's offset from its target, the margin it keeps from the edge and a pixel of rounding.
const SIDE_ALLOWANCE = 12 + 16 + 1;

export interface Insets {
  top: number;
  bottom: number;
}

interface Box {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

// What the shell's bars cover: the header only where it is sticky, and the tab or status bar.
export function viewportInsets(): Insets {
  const header = document.querySelector<HTMLElement>('[data-tour="header"]');
  const top = header && getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0;
  const barTops = [
    ...document.querySelectorAll<HTMLElement>('[data-tour="tab-bar"], [data-tour="status-bar"]'),
  ]
    .map((bar) => bar.getBoundingClientRect())
    .filter((rect) => rect.height > 0)
    .map((rect) => rect.top);
  const bottom = window.innerHeight - Math.min(window.innerHeight, ...barTops);
  return { top: top + GAP, bottom: bottom + GAP };
}

// A target in a bar that stays put needs no room made for it, and margins would scroll the page.
function isPinned(element: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const { position } = getComputedStyle(node);
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

export function scrollToTarget(element: HTMLElement, insets: Insets): void {
  if (isPinned(element)) {
    element.scrollIntoView({ block: "nearest" });
    return;
  }
  const room = window.innerHeight - insets.top - insets.bottom;
  const { scrollMarginTop, scrollMarginBottom } = element.style;
  element.style.scrollMarginTop = `${String(insets.top)}px`;
  element.style.scrollMarginBottom = `${String(insets.bottom)}px`;
  element.scrollIntoView({
    block: element.getBoundingClientRect().height > room ? "start" : "nearest",
  });
  element.style.scrollMarginTop = scrollMarginTop;
  element.style.scrollMarginBottom = scrollMarginBottom;
}

export function hasRoomBeside(
  target: Box,
  card: { width: number; height: number },
  viewport: { width: number; height: number },
  insets: Insets,
): boolean {
  const height = card.height + GAP * 2;
  const width = card.width + SIDE_ALLOWANCE;
  return (
    target.top - insets.top >= height ||
    viewport.height - insets.bottom - target.bottom >= height ||
    target.left >= width ||
    viewport.width - target.right >= width
  );
}
