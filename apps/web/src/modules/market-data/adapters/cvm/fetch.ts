import { unzipSync } from "fflate";

import type { ParsedCompanyFilings, ParsedCompanySectors, ParsedCompanyTickers } from "./parser";
import { parseFcaSectors, parseFcaTickers, parseIpeFilings } from "./parser";

export class CvmFetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "CvmFetchError";
  }
}

const CVM_OPEN_DATA = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC";
const REQUEST_TIMEOUT_MS = 30_000;
// The 2026 IPE zip is 1.7 MB and inflates to 15 MB; these bounds are an
// order of magnitude above that, so only a broken or hostile answer hits them.
const MAX_ZIP_BYTES = 32 * 1024 * 1024;
const MAX_ENTRY_BYTES = 256 * 1024 * 1024;

export function ipeFileUrl(year: number): string {
  return `${CVM_OPEN_DATA}/IPE/DADOS/ipe_cia_aberta_${String(year)}.zip`;
}

export function fcaFileUrl(year: number): string {
  return `${CVM_OPEN_DATA}/FCA/DADOS/fca_cia_aberta_${String(year)}.zip`;
}

// `null` when CVM has not generated that year's file yet (404), which is
// expected for the current year in its first days. Only the named entries
// are inflated, each within the entry cap.
async function fetchZipEntries(
  url: string,
  entryNames: readonly string[],
  fetchImpl: typeof fetch,
): Promise<Map<string, string> | null> {
  const label = entryNames.join(", ");
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new CvmFetchError(`CVM fetch failed for ${label}`, response.status);
  }
  if (Number(response.headers.get("content-length") ?? 0) > MAX_ZIP_BYTES) {
    throw new CvmFetchError(`CVM zip for ${label} is too large`);
  }
  const zipBytes = new Uint8Array(await response.arrayBuffer());
  if (zipBytes.byteLength > MAX_ZIP_BYTES) {
    throw new CvmFetchError(`CVM zip for ${label} is too large`);
  }
  const entries = unzipSync(zipBytes, {
    filter: (file) => entryNames.includes(file.name) && file.originalSize <= MAX_ENTRY_BYTES,
  });
  const decoder = new TextDecoder("latin1");
  const contents = new Map<string, string>();
  for (const entryName of entryNames) {
    const bytes = entries[entryName];
    if (!bytes) {
      throw new CvmFetchError(`CVM zip has no usable ${entryName}`);
    }
    contents.set(entryName, decoder.decode(bytes));
  }
  return contents;
}

export async function fetchIpeFilings(
  year: number,
  fetchImpl: typeof fetch = fetch,
): Promise<ParsedCompanyFilings | null> {
  const entryName = `ipe_cia_aberta_${String(year)}.csv`;
  const contents = await fetchZipEntries(ipeFileUrl(year), [entryName], fetchImpl);
  return contents === null ? null : parseIpeFilings(contents.get(entryName) ?? "");
}

export interface ParsedFca {
  tickers: ParsedCompanyTickers;
  sectors: ParsedCompanySectors;
}

// The securities table maps codes to companies (docs/adr/0060), the general
// table files each company's activity (docs/adr/0087).
export async function fetchFca(
  year: number,
  fetchImpl: typeof fetch = fetch,
): Promise<ParsedFca | null> {
  const securities = `fca_cia_aberta_valor_mobiliario_${String(year)}.csv`;
  const general = `fca_cia_aberta_geral_${String(year)}.csv`;
  const contents = await fetchZipEntries(fcaFileUrl(year), [securities, general], fetchImpl);
  if (contents === null) {
    return null;
  }
  return {
    tickers: parseFcaTickers(contents.get(securities) ?? ""),
    sectors: parseFcaSectors(contents.get(general) ?? ""),
  };
}
