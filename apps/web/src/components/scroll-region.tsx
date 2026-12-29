"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";

import { cn } from "@/lib/utils";

import { t } from "./strings";

export function ScrollRegion({ className, ...props }: ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const region = ref.current;
    if (!region) return;
    const observer = new ResizeObserver(() => {
      setScrolls(region.scrollWidth > region.clientWidth);
    });
    observer.observe(region);
    for (const child of region.children) observer.observe(child);
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      {...(scrolls ? { role: "group", tabIndex: 0, "aria-label": t.scrollRegion } : {})}
      className={cn(
        "focus-visible:outline-ring overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2",
        className,
      )}
      {...props}
    />
  );
}
