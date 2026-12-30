import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Panel({
  title,
  titleId,
  subtitle,
  children,
  className,
}: {
  title?: string;
  // Makes the heading a target focus can be moved to.
  titleId?: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "border-border bg-card flex flex-col gap-3 rounded-[var(--radius)] border p-4",
        className,
      )}
    >
      {title && (
        <div>
          <h2
            id={titleId}
            tabIndex={titleId ? -1 : undefined}
            className={cn(
              "text-[13px] font-medium",
              titleId &&
                "focus-visible:ring-ring/50 -mx-1 w-fit rounded-sm px-1 outline-none focus-visible:ring-3",
            )}
          >
            {title}
          </h2>
          {subtitle && <p className="text-muted-foreground text-xs">{subtitle}</p>}
        </div>
      )}
      {children}
    </section>
  );
}
