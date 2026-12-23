import type { InstrumentsTable } from "./parser";

type Cell = InstrumentsTable["values"][number][number];

export function instrumentsTable(
  columns: string,
  ...rows: ReadonlyArray<readonly Cell[]>
): InstrumentsTable {
  return {
    columns: columns.split(" ").map((name) => ({ name })),
    values: rows.map((row) => [...row]),
  };
}
