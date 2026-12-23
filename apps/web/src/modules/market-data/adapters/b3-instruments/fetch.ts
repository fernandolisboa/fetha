import type { ParsedInstrumentsRegistry } from "./parser";
import { columnIndex, instrumentsTableSchema, parseInstrumentsRegistry } from "./parser";

export class InstrumentsFetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "InstrumentsFetchError";
  }
}

const TABLE_EXPORT_URL = "https://arquivos.b3.com.br/bdi/table/export";

// The first read of a date takes 10-17 s, and B3 can hold one for 30 s before answering 500.
const TIMEOUT_MS = 45_000;

export async function fetchInstrumentsRegistry(
  session: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ParsedInstrumentsRegistry> {
  const response = await fetchImpl(TABLE_EXPORT_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      Name: "InstrumentsEquities",
      Date: session,
      FinalDate: session,
      ClientId: "",
      Filters: {},
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new InstrumentsFetchError(
      `instruments registry download failed for ${session}`,
      response.status,
    );
  }
  const body: unknown = await response.json();
  const table = instrumentsTableSchema.parse(body);
  if (table.values.length === 0) {
    throw new InstrumentsFetchError(`instruments registry has no rows for ${session}`);
  }
  const reportDate = columnIndex(table, "RptDt");
  if (table.values.some((row) => !String(row[reportDate]).startsWith(session))) {
    throw new InstrumentsFetchError(
      `instruments registry has rows of another session than ${session}`,
    );
  }
  return parseInstrumentsRegistry(table);
}
