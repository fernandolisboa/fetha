import { isTabBarCell, type DestinationHref } from "@/modules/shell/client";

import { t } from "./strings";

type TourStepId = keyof typeof t.tour.steps;

export interface TourTarget {
  selector: string;
  side: "bottom" | "left" | "right" | "top";
}

// Targets in order of preference: the first one on screen anchors the card,
// so a rail step points at the left rail on a wide screen, at the floating
// dock in the Dock layout (ADR-0071), at the header tabs in the Studio layout
// (ADR-0069) and at the bottom tab bar under 768px, where all three are hidden
// (#243).
export interface TourStep {
  id: string;
  targets: readonly TourTarget[];
  title: string;
  body: string;
}

const RAIL = '[data-tour="rail"]';
const DOCK = '[data-tour="dock"]';
const TOP_NAV = '[data-tour="top-nav"]';
const TAB_BAR = '[data-tour="tab-bar"]';

function navigation(link = "", tabBarLink = link): readonly TourTarget[] {
  return [
    { selector: `${RAIL}${link}`, side: "right" },
    { selector: `${DOCK}${link}`, side: "right" },
    { selector: `${TOP_NAV}${link}`, side: "bottom" },
    { selector: `${TAB_BAR}${tabBarLink}`, side: "top" },
  ];
}

function destinationLink(href: DestinationHref): readonly TourTarget[] {
  const link = ` a[href="${href}"]`;
  // A destination without its own tab-bar cell lives in the "Mais" menu, which is closed.
  return navigation(link, isTabBarCell(href) ? link : " [data-tab-more]");
}

function step(id: TourStepId, targets: readonly TourTarget[]): TourStep {
  const copy = t.tour.steps[id];
  return { id, targets, title: copy.title, body: copy.body };
}

export const tourSteps: readonly TourStep[] = [
  step("welcome", []),
  step("rail", navigation()),
  step("commandSearch", [{ selector: '[data-tour="command-search"]', side: "bottom" }]),
  step("addInstrument", [{ selector: '[data-tour="add-instrument"]', side: "bottom" }]),
  step("signals", destinationLink("/sinais")),
  step("strategies", destinationLink("/estrategias")),
  step("portfolio", destinationLink("/carteira")),
  step("journal", destinationLink("/diario")),
  step("accountMenu", [{ selector: '[data-tour="account-menu"]', side: "bottom" }]),
];
