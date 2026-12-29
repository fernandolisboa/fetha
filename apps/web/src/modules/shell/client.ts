// A client-safe barrel: the shell module's default entry point
// (`@/modules/shell`) also re-exports `AppShell`, which pulls in the
// server-only account menu (`next/headers`). A "use client" component in
// another module needs `Panel` or `EmptyState` without dragging that whole
// graph into its bundle.
export { EmptyState } from "./components/empty-state";
export { ErrorScreen } from "./components/error-screen";
export { NotFoundScreen } from "./components/not-found-screen";
export { Panel } from "./components/panel";
export { destinations, isTabBarCell, type Destination, type DestinationHref } from "./destinations";
