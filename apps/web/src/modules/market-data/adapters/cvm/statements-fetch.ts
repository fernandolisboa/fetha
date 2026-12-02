import { Unzip, UnzipInflate } from "fflate";

import type { StatementForm } from "../../schema";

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

export function statementsFileName(form: StatementForm, year: number): string {
  return `${form}_cia_aberta_${String(year)}.zip`;
}

export function statementsFileUrl(form: StatementForm, year: number): string {
  return `${CVM_OPEN_DATA}/${form.toUpperCase()}/DADOS/${statementsFileName(form, year)}`;
}

export type StatementsFetch =
  | { status: "absent" }
  | { status: "unchanged" }
  | { status: "read"; lastModified: string | null; parsed: ParsedCompanyStatements };

export interface StatementsFetchLimits {
  maxEntryBytes: number;
}

const DEFAULT_LIMITS: StatementsFetchLimits = { maxEntryBytes: MAX_ENTRY_BYTES };

// Inflates only the entries the parser reads, chunk by chunk as the
// download arrives, and hands each line over as soon as it is complete, so
// no entry is ever held inflated whole. fflate still buffers the compressed
// bytes of an entry until it reaches that entry's end, which the zip cap
// bounds (docs/adr/0083). A wanted name that appears twice can only be a
// crafted zip, and is refused rather than parsed twice.
async function streamEntries(
  body: ReadableStream<Uint8Array>,
  wanted: ReadonlySet<string>,
  parser: StatementsParser,
  file: string,
  limits: StatementsFetchLimits,
): Promise<ReadonlySet<string>> {
  const seen = new Set<string>();
  const decoder = new TextDecoder("latin1");
  const maxInflatedBytes = wanted.size * limits.maxEntryBytes;
  let inflatedInFile = 0;
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (entry) => {
    if (!wanted.has(entry.name)) {
      return;
    }
    if (seen.has(entry.name)) {
      throw new CvmFetchError(`CVM zip ${file} repeats entry ${entry.name}`);
    }
    if ((entry.originalSize ?? 0) > limits.maxEntryBytes) {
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
      inflatedInFile += chunk.byteLength;
      if (inflated > limits.maxEntryBytes || inflatedInFile > maxInflatedBytes) {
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
  let completed = false;
  try {
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      received += value.byteLength;
      if (received > MAX_ZIP_BYTES) {
        throw new CvmFetchError(`CVM zip ${file} is too large`);
      }
      unzip.push(value);
    }
    unzip.push(new Uint8Array(0), true);
    completed = true;
  } finally {
    if (!completed) {
      await reader.cancel().catch(() => undefined);
    }
  }
  return seen;
}

// CVM regenerates every yearly file each week, so a file whose
// `Last-Modified` matches the one last read is not downloaded again: the
// request is conditional, and a server that ignores the condition still has
// its body discarded unread. `absent` is a 404: the year's file not
// generated yet.
export async function fetchCompanyStatements(
  form: StatementForm,
  year: number,
  knownLastModified: string | null,
  fetchImpl: typeof fetch,
  limits: StatementsFetchLimits = DEFAULT_LIMITS,
): Promise<StatementsFetch> {
  const file = statementsFileName(form, year);
  const response = await fetchImpl(statementsFileUrl(form, year), {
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

  const entries = statementEntries(form, year);
  const parser = createStatementsParser(form, year);
  const seen = await streamEntries(response.body, new Set(entries.keys()), parser, file, limits);
  if (!seen.has(`${form}_cia_aberta_${String(year)}.csv`)) {
    throw new CvmFetchError(`CVM zip ${file} has no document index`);
  }
  return { status: "read", lastModified, parsed: parser.finish() };
}
