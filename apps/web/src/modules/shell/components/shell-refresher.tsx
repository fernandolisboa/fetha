"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { createShellRefresh } from "../shell-refresh";

const shell = createShellRefresh();

// Next does not re-render a layout on a soft navigation, so the header's quotes and unread count
// would stay as they were at the last document load. `renderedAt` only marks a new server render;
// the age is measured on this device's clock.
export function ShellRefresher({ renderedAt }: { renderedAt: number }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    shell.rendered();
  }, [renderedAt]);

  useEffect(() => {
    const refreshIfStale = () => {
      // Offline, a refresh would fall back to a full load of the offline page.
      if (document.visibilityState === "visible" && navigator.onLine) {
        shell.refreshIfStale(() => {
          router.refresh();
        });
      }
    };
    refreshIfStale();
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfStale);
    };
  }, [pathname, router]);

  return null;
}
