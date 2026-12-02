import { Unzip, UnzipInflate } from "fflate";

import type { StatementDocument } from "../../schema";

import { CvmFetchError } from "./fetch";
import {
  createStatementsParser,
  statementEntries,
  type ParsedCompanyStatements,
  type StatementsParser,
} from "./statements-parser";

const CVM_OPEN_DATA = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC";
// The ITR 2025 zip is 31.7 MB and its largest needed entry inflates to
// 93 MB (docs/adr/0083); the bounds leave room for a few more years of
// growth while a broken or hostile answer still hits them.
const MAX_ZIP_BYTES = 64 * 1024 * 1024;
const MAX_ENTRY_BYTES = 256 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

export function statementsFileName(document: StatementDocument, year: number): string {
  return `${document}_cia_aberta_${String(year)}.zip`;
}

export function statementsFileUrl(document: StatementDocument, year: number): string {
  return `${CVM_OPEN_DATA}/${document.toUpperCase()}/DADOS/${statementsFileName(document, year)}`;
}

export type StatementsFetch =
  | { status: "absent" }
  | { status: "unchanged" }
  | { status: "read"; lastModified: string | null; parsed: ParsedCompanyStatements };

// Inflates only the entries the parser reads, chunk by chunk as the
// download arrives, and hands each line over as soon as it is complete: no
// entry, and not even the zip itself, is ever held whole (docs/adr/0083).
async function streamEntries(
  body: ReadableStream<Uint8Array>,
  wanted: ReadonlySet<string>,
  parser: StatementsParser,
  file: string,
): Promise<ReadonlySet<string>> {
  const seen = new Set<string>();
  const decoder = new TextDecoder("latin1");
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (entry) => {
    if (!wanted.has(entry.name)) {
      return;
    }
    if ((entry.originalSize ?? 0) > MAX_ENTRY_BYTES) {
      throw new CvmFetchError(`CVM entry ${entry.name} is too large`);
    }
    seen.add(entry.name);
    let inflated = 0;
    let rest = "";
    entry.ondata = (error, chunk, final) => {
      if (error) {
        throw new CvmFetchError(`CVM entry ${entry.name} does not inflate: ${error.message}`);
      }
      inflated += chunk.byteLength;
      if (inflated > MAX_ENTRY_BYTES) {
        throw new CvmFetchError(`CVM entry ${entry.name} is too large`);
      }
      const lines = (rest + decoder.decode(chunk)).split("\n");
      rest = final ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        parser.line(entry.name, line);
      }
    };
    entry.start();
  };

  const reader = body.getReader();
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > MAX_ZIP_BYTES) {
      await reader.cancel();
      throw new CvmFetchError(`CVM zip ${file} is too large`);
    }
    unzip.push(value);
  }
  unzip.push(new Uint8Array(0), true);
  return seen;
}

// CVM regenerates every yearly file each week, so a file whose
// `Last-Modified` matches the one last read is not downloaded again: the
// request is conditional, and a server that ignores the condition still has
// its body discarded unread. `absent` is a 404: the year's file not
// generated yet.
export async function fetchCompanyStatements(
  document: StatementDocument,
  year: number,
  knownLastModified: string | null,
  fetchImpl: typeof fetch,
): Promise<StatementsFetch> {
  const file = statementsFileName(document, year);
  const response = await fetchImpl(statementsFileUrl(document, year), {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...(knownLastModified ? { headers: { "If-Modified-Since": knownLastModified } } : {}),
  });
  if (response.status === 404) {
    return { status: "absent" };
  }
  const lastModified = response.headers.get("last-modified");
  if (
    response.status === 304 ||
    (knownLastModified !== null && lastModified === knownLastModified)
  ) {
    await response.body?.cancel();
    return { status: "unchanged" };
  }
  if (!response.ok || !response.body) {
    throw new CvmFetchError(`CVM fetch failed for ${file}`, response.status);
  }
  if (Number(response.headers.get("content-length") ?? 0) > MAX_ZIP_BYTES) {
    await response.body.cancel();
    throw new CvmFetchError(`CVM zip ${file} is too large`);
  }

  const entries = statementEntries(document, year);
  const parser = createStatementsParser(document, year);
  const seen = await streamEntries(response.body, new Set(entries.keys()), parser, file);
  if (!seen.has(`${document}_cia_aberta_${String(year)}.csv`)) {
    throw new CvmFetchError(`CVM zip ${file} has no document index`);
  }
  return { status: "read", lastModified, parsed: parser.finish() };
}
