import { t } from "./strings";

import type { TourStep } from "./tour-steps";

// The asset page's own 3-step tour (ADR-0046 addendum, #304): same
// machinery as the main tour, its own steps and its own targets, set by the
// asset page itself.
export const assetTourSteps: readonly TourStep[] = [
  {
    id: "assetChart",
    targets: [{ selector: '[data-tour="asset-chart"]', side: "bottom" }],
    title: t.assetTour.steps.assetChart.title,
    body: t.assetTour.steps.assetChart.body,
  },
  {
    id: "assetReading",
    targets: [{ selector: '[data-tour="asset-reading"]', side: "left" }],
    title: t.assetTour.steps.assetReading.title,
    body: t.assetTour.steps.assetReading.body,
  },
  {
    id: "assetExpectation",
    // An index page has no expectation panel: the step falls back to the follow panel.
    targets: [
      { selector: '[data-tour="asset-expectation"]', side: "top" },
      { selector: '[data-tour="asset-next-steps"]', side: "left" },
    ],
    title: t.assetTour.steps.assetExpectation.title,
    body: t.assetTour.steps.assetExpectation.body,
  },
];
