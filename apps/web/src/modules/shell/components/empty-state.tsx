import type { ReactNode } from "react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface EmptyStateAction {
  label: string;
  href: string;
}

export function EmptyState({
  title,
  sentence,
  action,
  compact = false,
  children,
}: {
  title: string;
  sentence: string;
  action?: EmptyStateAction;
  compact?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-1 flex-col items-center justify-center gap-3 text-center",
        compact ? "py-6" : "py-16",
      )}
    >
      <h2 className="text-[15px] font-medium">{title}</h2>
      <p className="text-muted-foreground max-w-md text-sm text-pretty">{sentence}</p>
      {action ? (
        <Link href={action.href} className={buttonVariants()}>
          {action.label}
        </Link>
      ) : null}
      {children}
    </div>
  );
}
