import {
  ArrowLeftRight,
  Eye,
  Bell,
  TrendingUp,
  Wallet,
  BookOpen,
  GraduationCap,
  Settings,
  type LucideIcon,
} from "lucide-react";

import { t } from "./strings";

export type DestinationHref =
  "/" | "/sinais" | "/estrategias" | "/carteira" | "/diario" | "/aprender" | "/configuracoes";

export type NavigationHref = DestinationHref | "/forex";

export interface Destination<Href extends NavigationHref = DestinationHref> {
  href: Href;
  label: string;
  icon: LucideIcon;
  showUnreadBadge?: boolean;
}

export function destinations(): Destination[] {
  return [
    { href: "/", label: t.destinations.watchlist, icon: Eye },
    { href: "/sinais", label: t.destinations.signals, icon: Bell, showUnreadBadge: true },
    { href: "/estrategias", label: t.destinations.strategies, icon: TrendingUp },
    { href: "/carteira", label: t.destinations.portfolio, icon: Wallet },
    { href: "/diario", label: t.destinations.journal, icon: BookOpen },
    { href: "/aprender", label: t.destinations.learn, icon: GraduationCap },
    { href: "/configuracoes", label: t.destinations.settings, icon: Settings },
  ];
}

// The forex module's entry is for a user with a saved key, on desktop only (docs/adr/0090
// section 1): the phone tab bar and the guide keep `destinations()`'s seven.
export function navigationDestinations({
  forex,
}: {
  forex: boolean;
}): Destination<NavigationHref>[] {
  const seven: Destination<NavigationHref>[] = destinations();
  if (!forex) return seven;
  const at = seven.findIndex((destination) => destination.href === "/estrategias") + 1;
  return [
    ...seven.slice(0, at),
    { href: "/forex", label: t.destinations.forex, icon: ArrowLeftRight },
    ...seven.slice(at),
  ];
}

const TAB_BAR_CELLS: readonly DestinationHref[] = ["/", "/sinais", "/carteira", "/diario"];

// Seven labelled cells do not fit at 320px: the phone tab bar shows four and keeps the rest in
// its "Mais" menu.
export function isTabBarCell(href: DestinationHref): boolean {
  return TAB_BAR_CELLS.includes(href);
}

export function tabBarDestinations(): { cells: Destination[]; more: Destination[] } {
  const all = destinations();
  return {
    cells: all.filter((destination) => isTabBarCell(destination.href)),
    more: all.filter((destination) => !isTabBarCell(destination.href)),
  };
}

// A destination stays current on its own sub-pages (`/estrategias/<id>`,
// `/carteira/nova-operacao`); the watchlist at `/` only on itself, or every
// page would light it.
export function isActiveDestination(pathname: string, href: NavigationHref): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

// A tab-bar cell at 320px fits two digits; the rail shows the same text so
// the count does not change when the viewport crosses 768px.
const MAX_SHOWN_UNREAD = 99;

export function formatUnreadCount(count: number): string {
  return count > MAX_SHOWN_UNREAD ? `${String(MAX_SHOWN_UNREAD)}+` : String(count);
}
