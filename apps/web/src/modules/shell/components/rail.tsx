"use client";

import { startTransition, useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { Centavos } from "@fetha/contracts";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { setRailCollapsedAction } from "@/modules/preferences/client";

import { DeclaredCapitalValue } from "./declared-capital";
import { DestinationLink, useDestinationPathname } from "./navigation";
import { formatUnreadCount, isActiveDestination, navigationDestinations } from "../destinations";
import { t } from "../strings";

export function Rail({
  initialCollapsed,
  unreadSignalCount,
  declaredCapital,
  forexEntry,
}: {
  initialCollapsed: boolean;
  unreadSignalCount: number;
  declaredCapital: Centavos | null;
  forexEntry: boolean;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const pathname = useDestinationPathname();

  function toggle() {
    const previous = collapsed;
    const next = !previous;
    setCollapsed(next);
    startTransition(() => {
      void setRailCollapsedAction(next)
        .then((result) => {
          if (result.status === "error") {
            setCollapsed(previous);
          }
        })
        .catch(() => {
          setCollapsed(previous);
        });
    });
  }

  return (
    <nav
      aria-label={t.rail.navigationLabel}
      data-tour="rail"
      data-collapsed={collapsed}
      className={cn(
        "border-border bg-card sticky top-[calc(var(--shell-header-height)+env(safe-area-inset-top))] flex h-[calc(100dvh_-_var(--shell-header-height)_-_env(safe-area-inset-top)_-_env(safe-area-inset-bottom))] flex-col gap-0.5 self-start overflow-x-hidden overflow-y-auto border-r py-3 transition-[width] duration-[180ms] max-md:hidden",
        collapsed ? "w-14 items-center px-1" : "w-[200px] px-2",
        "max-lg:w-14 max-lg:items-center max-lg:px-1",
      )}
    >
      {navigationDestinations({ forex: forexEntry }).map((destination) => {
        const active = isActiveDestination(pathname, destination.href);
        return (
          <DestinationLink
            key={destination.href}
            href={destination.href}
            title={destination.label}
            className={cn(
              "touch:min-h-11 flex items-center gap-2.5 rounded-[var(--radius)] px-3 py-2 text-[13px]",
              active ? "bg-secondary text-primary" : "text-muted-foreground hover:bg-secondary",
            )}
          >
            <destination.icon className="size-4 shrink-0" aria-hidden />
            <span className={cn("flex-1 truncate max-lg:hidden", collapsed && "hidden")}>
              {destination.label}
            </span>
            {destination.showUnreadBadge && unreadSignalCount > 0 ? (
              <Badge
                variant="secondary"
                className={cn(
                  "bg-primary text-primary-foreground ml-auto font-mono text-[11px] tabular-nums max-lg:hidden",
                  collapsed && "hidden",
                )}
              >
                {formatUnreadCount(unreadSignalCount)}
              </Badge>
            ) : null}
          </DestinationLink>
        );
      })}

      <button
        type="button"
        onClick={toggle}
        aria-label={collapsed ? t.rail.expand : t.rail.collapse}
        className="text-muted-foreground hover:bg-secondary touch:min-h-11 mt-2 flex items-center gap-2.5 rounded-[var(--radius)] px-3 py-2 text-[13px] max-lg:hidden"
      >
        {collapsed ? (
          <PanelLeftOpen className="size-4" aria-hidden />
        ) : (
          <PanelLeftClose className="size-4" aria-hidden />
        )}
      </button>

      <div
        className={cn(
          "text-muted-foreground mt-auto px-3 py-2 text-xs max-lg:hidden",
          collapsed && "hidden",
        )}
      >
        <div>{t.rail.declaredCapital}</div>
        <DeclaredCapitalValue declaredCapital={declaredCapital} />
      </div>
    </nav>
  );
}
