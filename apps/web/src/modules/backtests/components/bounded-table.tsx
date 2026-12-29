"use client";

import { useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

import { t } from "../strings";

const VISIBLE_ROWS = 10;

export function boundedIndexes(pinned: readonly boolean[], limit: number): number[] {
  return pinned.flatMap((keep, index) => (keep || index < limit ? [index] : []));
}

export function BoundedTable({
  kind,
  head,
  rows,
}: {
  kind: "operations" | "missedEntries" | "limitBreaches";
  head: { label: string; numeric?: boolean }[];
  rows: { node: ReactNode; pinned?: boolean }[];
}) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const strings = t.report.rows;
  const shown = boundedIndexes(
    rows.map((row) => row.pinned ?? false),
    VISIBLE_ROWS,
  );
  const bounded = shown.length < rows.length;
  const visible = expanded ? rows : shown.map((index) => rows[index]);

  return (
    <>
      <table
        className="w-full text-left text-sm [&_td:not(:first-child)]:pl-3 [&_th:not(:first-child)]:pl-3"
        data-stacked=""
      >
        <thead>
          <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
            {head.map((column) => (
              <th
                key={column.label}
                className={column.numeric ? "py-2 text-right font-normal" : "py-2 font-normal"}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody id={bodyId}>{visible.map((row) => row?.node)}</tbody>
      </table>
      {bounded ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={expanded}
            aria-controls={bodyId}
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            {expanded ? strings.showLess : strings.showAll[kind](rows.length)}
          </Button>
          {expanded ? null : (
            <p className="text-muted-foreground text-xs">
              {strings.showing[kind](VISIBLE_ROWS, rows.length, shown.length - VISIBLE_ROWS)}
            </p>
          )}
        </div>
      ) : null}
    </>
  );
}
