"use client";

import { MoreHorizontal } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { DestinationLink, useDestinationPathname } from "./navigation";
import { formatUnreadCount, isActiveDestination, tabBarDestinations } from "../destinations";
import { t } from "../strings";

const CELL =
  "relative flex h-full min-w-0 flex-col items-center justify-center gap-0.5 text-[11px] leading-3 whitespace-nowrap transition-colors duration-[120ms]";
const ACTIVE_CELL =
  "text-primary before:bg-primary before:absolute before:inset-x-3 before:top-0 before:h-0.5";
const IDLE_CELL = "text-muted-foreground active:bg-secondary";

export function TabBar({
  unreadSignalCount,
  floating = false,
}: {
  unreadSignalCount: number;
  floating?: boolean;
}) {
  const pathname = useDestinationPathname();
  const { cells, more } = tabBarDestinations();
  const moreActive = more.some((destination) => isActiveDestination(pathname, destination.href));

  return (
    <nav
      aria-label={t.rail.navigationLabel}
      data-tour="tab-bar"
      data-floating={floating}
      className={cn(
        "border-border bg-card fixed z-30 grid grid-cols-5 md:hidden",
        floating
          ? "right-[calc(var(--shell-float-inset)+env(safe-area-inset-right))] bottom-[calc(var(--shell-float-inset)+env(safe-area-inset-bottom))] left-[calc(var(--shell-float-inset)+env(safe-area-inset-left))] h-14 overflow-hidden rounded-[calc(var(--radius)*2)] border shadow-[var(--shell-float-shadow)]"
          : "inset-x-0 bottom-0 h-[calc(3.5rem+env(safe-area-inset-bottom))] border-t pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]",
      )}
    >
      {cells.map((destination) => {
        const active = isActiveDestination(pathname, destination.href);
        const unread = destination.showUnreadBadge && unreadSignalCount > 0;
        return (
          <DestinationLink
            key={destination.href}
            href={destination.href}
            className={cn(CELL, active ? ACTIVE_CELL : IDLE_CELL)}
          >
            <destination.icon className="size-5" aria-hidden />
            <span>{destination.label}</span>
            {unread ? (
              <span className="bg-primary text-primary-foreground absolute top-1 left-1/2 ml-1 min-w-4 rounded-full px-1 text-center font-mono text-[10px] leading-4 tabular-nums">
                {formatUnreadCount(unreadSignalCount)}
              </span>
            ) : null}
          </DestinationLink>
        );
      })}
      <DropdownMenu>
        <DropdownMenuTrigger
          data-tab-more=""
          aria-current={moreActive ? "true" : undefined}
          className={cn(CELL, moreActive ? ACTIVE_CELL : IDLE_CELL)}
        >
          <MoreHorizontal className="size-5" aria-hidden />
          <span>{t.tabBar.more}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="end" className="w-52">
          {more.map((destination) => (
            <DropdownMenuLinkItem
              key={destination.href}
              render={<DestinationLink href={destination.href} />}
              className={cn(
                "min-h-11 gap-3 px-3",
                isActiveDestination(pathname, destination.href) && "text-primary",
              )}
            >
              <destination.icon aria-hidden />
              {destination.label}
            </DropdownMenuLinkItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}
