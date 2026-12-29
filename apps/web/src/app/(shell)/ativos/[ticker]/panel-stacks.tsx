import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const stack = "flex min-w-0 flex-col gap-[14px]";

// Explicit column stacks under container queries, never CSS multicolumn (DESIGN.md). With three,
// the last spans both columns of the middle width and splits itself in two.
export function PanelStacks({ stacks }: { stacks: ReactNode[][] }) {
  const filled = stacks
    .map((panels) => panels.filter(Boolean))
    .filter((panels) => panels.length > 0);
  if (filled.length === 0) return null;
  return (
    <div
      className={cn(
        "grid grid-cols-1 items-start gap-[14px]",
        filled.length === 2 && "@3xl:grid-cols-2",
        filled.length === 3 && "@3xl:grid-cols-2 @5xl:grid-cols-3",
      )}
    >
      {filled.map((panels, index) => (
        <div
          key={index}
          data-column
          className={cn(
            stack,
            index === 2 &&
              "@3xl:col-span-2 @3xl:grid @3xl:grid-cols-2 @3xl:items-start @5xl:col-span-1 @5xl:flex @5xl:items-stretch",
          )}
        >
          {panels}
        </div>
      ))}
    </div>
  );
}
