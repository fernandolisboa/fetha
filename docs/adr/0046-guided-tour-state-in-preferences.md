---
status: accepted
date: 2026-09-28
---

# The guided tour is hand-built on the Popover and its dismissal lives in preferences (#231)

## Context

The owner asked for a guided tour that dims the screen, focuses one component per step and tells
the user where to click, with a dismiss that some users will take and that must stay taken. Three
choices had no precedent: which library draws the tour, where "dismissed" is stored, and when the
tour starts.

## Decision

- **No tour library.** The step card is the shadcn `Popover` (Base UI), anchored to the step's
  element through the Positioner's `anchor` prop, modal, with `PopoverClose` as "Pular tour" and
  "Concluir". The dim layer is one fixed element whose `box-shadow` cuts out the target's rect. It is black
  at 60% in every theme, heavier than the Dialog backdrop, because everything but one element must
  recede.
  Tour libraries (driver.js, shepherd, react-joyride) inject their own styles and dialog markup:
  the first fights the enforced nonce CSP (ADR-0035), the second the rule that interactive
  primitives come from shadcn.
- **Targets are `data-tour` attributes** on shell and watchlist elements (`rail`, `tab-bar`,
  `add-instrument`, `account-menu`) and the rail's and tab bar's own links, selected by their typed
  destination href. `data-tour="<name>"` is the contract between a module's markup and the tour;
  renaming or removing one means updating `help/tour-steps.ts`. A step lists its targets in order
  of preference and anchors on the first one on screen: the navigation steps try the rail, then
  the bottom tab bar that replaces it under 768px (#243). A step with no target on screen (the
  watchlist's button on another page) shows centered with a full dim.
- **Dismissal is `preferences.tour_dismissed_at`**, per user, nullable, written by
  `dismissTourAction` on "Pular tour", Escape and "Concluir". It keeps the first timestamp. Not
  `localStorage`: the installed PWA and a second browser must agree, and a cleared site data must
  not bring the tour back. The value is an interface preference, covered by the privacy policy's
  "preferências de tema e de layout", exported with the rest of `preferences` and deleted with the
  account.
- **Auto-start** on any signed-in shell load while the column is null, existing accounts included,
  600ms after mount so the redirect that lands a new account on the shell has settled.
- **Replay** from `/como-usar` ("Refazer o tour") navigates to the watchlist and starts the tour on
  the client without clearing the column.
- Steps name only features that work today; `Ctrl K` search stays out until #233 wires it.

## Consequences

- A new shell element worth pointing at gets a `data-tour` attribute and a step in
  `help/tour-steps.ts`; the e2e `tour.spec.ts` walks every step.
- Every e2e spec except `tour.spec.ts` imports `test` from `e2e/tour.ts`, whose page fixture skips
  the tour like a user would; `registerAndSignIn` closes it with Escape before the spec starts.

## Addendum: a contextual tour on the first asset page (2026-10-13, #304)

A layman owner asked the asset page (`/ativos/[ticker]`) to explain itself the first time he opens
one, the same way the shell explains itself once. Three new anchors on that page —
`[data-tour="asset-reading"]` (the asset's reading panel), `[data-tour="asset-expectation"]` (the
"O que você espera" panel, #515; on an index page, which has none, the step falls back to
`[data-tour="asset-next-steps"]`, the follow panel) and `[data-tour="asset-chart"]` (the candle
chart) — get their
own three-step tour, dismissed the same way: `preferences.asset_tour_dismissed_at`, nullable,
written once by `dismissAssetTourAction` and never moved again (`PreferencesRepository.
dismissAssetTour`, same `coalesce`-on-conflict shape as `dismissTour`).

The hand-built machinery this ADR chose — the shadcn `Popover`, the spotlight, the
target-on-screen fallback — is shared, not duplicated: `help/components/guided-tour.tsx` now
exports a step-list-and-dismiss-agnostic `GuidedTour` underneath both `TourProvider` (the main
tour, unchanged for its own caller) and the new `AssetTour` component. `AssetTour({ autoStart:
boolean })` renders nothing visible until `autoStart`; the asset page computes that boolean itself
from `getPreferences()` (`preferences.tourDismissed && !preferences.assetTourDismissed`) so the two
tours never auto-start together, and passes it in. Auto-start still waits 600ms after mount and is
cancelled by the first pointer or key event, exactly like the shell's own tour. No replay button
exists for this one: it is short enough that re-reading the guide's own prose covers it.

2026-12-29 (#511): a destination with no cell of its own on the phone tab bar anchors its tour step on
the "Mais" trigger (`[data-tab-more]`), since the menu is closed during the tour.

## Addendum: the home page's first steps keep their state in preferences (2026-12-29, #514)

The home page lists four first steps until they are all done or dismissed. One nullable
timestamp on `preferences` holds what cannot be derived, `first_steps_dismissed_at`, with
`dismissTour`'s `coalesce` shape. It is written by "Dispensar" and by the first home page load
that finds all four done, so emptying the watchlist later does not bring the steps back. It is an
interface preference like `tour_dismissed_at`, exported and deleted with the account.

The four ticks are read from data already held: a declared risk profile, a non-empty watchlist,
the asset page's tour closed or finished (`asset_tour_dismissed_at`; it opens by itself on the
first asset page visit of a user who closed the main tour), and a decision on a suggestion or
research idea or any operation in any portfolio. No record of which pages a user opened is kept:
that would be new behavioural data, outside the privacy policy.
