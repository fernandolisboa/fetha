import type { ReactNode } from "react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export interface EmptyStateAction {
  label: string;
  href: string;
}

export function EmptyState({
  title,
  sentence,
  action,
  children,
}: {
  title: string;
  sentence: string;
  action?: EmptyStateAction;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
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
