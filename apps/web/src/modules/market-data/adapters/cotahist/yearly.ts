import { pipeline } from "node:stream/promises";
import { createInflateRaw } from "node:zlib";

import { CotahistFetchError, decodeLine, downloadFailure } from "./fetch";
import { cashQuotationSession, isTrailerLine } from "./parser";

// ZIP local file header (PKWARE APPNOTE 4.3.7).
const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const LOCAL_HEADER_BYTES = 30;
const DEFLATE_METHOD = 8;
const NEWLINE = 0x0a;
const CARRIAGE_RETURN = 0x0d;
// Hand-started only, and the clock also covers the caller-paced parsing of some 80 MB.
const YEARLY_TIMEOUT_MS = 600_000;

export function cotahistYearlyFileUrl(year: number): string {
  return `https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A${String(year)}.ZIP`;
}

// Not fflate's streaming `Unzip`: 0.8.3 fails with "unexpected EOF" about 400 MB into the intact
// COTAHIST_A2025.ZIP, so the one entry's deflate data goes to Node's inflate instead.
async function* deflateDataOfFirstEntry(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  let header = Buffer.alloc(0);
  let inData = false;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    if (inData) {
      yield part.value;
      continue;
    }
    header = Buffer.concat([header, part.value]);
    if (header.length < LOCAL_HEADER_BYTES) {
      continue;
    }
    if (
      header.readUInt32LE(0) !== LOCAL_HEADER_SIGNATURE ||
      header.readUInt16LE(8) !== DEFLATE_METHOD
    ) {
      throw new CotahistFetchError("COTAHIST file is not a deflated zip");
    }
    const dataStart = LOCAL_HEADER_BYTES + header.readUInt16LE(26) + header.readUInt16LE(28);
    if (header.length > dataStart) {
      inData = true;
      yield header.subarray(dataStart);
    }
  }
}

async function readCashLines(
  year: number,
  range: { from: string; to: string },
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<Map<string, string[]>> {
  const response = await fetchImpl(cotahistYearlyFileUrl(year), { signal });
  if (!response.ok || !response.body) {
    throw new CotahistFetchError(`COTAHIST fetch failed for ${String(year)}`, response.status);
  }

  const bySession = new Map<string, string[]>();
  let rest = new Uint8Array(0);
  const seen = { trailer: false };

  function readLine(bytes: Uint8Array): void {
    const end = bytes.at(-1) === CARRIAGE_RETURN ? bytes.length - 1 : bytes.length;
    const line = decodeLine(bytes.subarray(0, end));
    seen.trailer ||= isTrailerLine(line);
    const session = cashQuotationSession(line);
    if (session === undefined || session < range.from || session > range.to) {
      return;
    }
    const lines = bySession.get(session);
    if (lines) {
      lines.push(line);
    } else {
      bySession.set(session, [line]);
    }
  }

  function readChunk(data: Uint8Array): void {
    const bytes = new Uint8Array(rest.length + data.length);
    bytes.set(rest);
    bytes.set(data, rest.length);
    let start = 0;
    let newline = bytes.indexOf(NEWLINE);
    while (newline !== -1) {
      readLine(bytes.subarray(start, newline));
      start = newline + 1;
      newline = bytes.indexOf(NEWLINE, start);
    }
    rest = bytes.slice(start);
  }

  // The inflate output decides completion: it ends with the deflate data, while the zip still has a
  // data descriptor and a central directory to send, which fails a pipeline awaited as a whole. A
  // download error before that end destroys `inflate`, so it rejects the loop below.
  const inflate = createInflateRaw();
  pipeline(deflateDataOfFirstEntry(response.body), inflate).catch(() => undefined);
  for await (const chunk of inflate as AsyncIterable<Buffer>) {
    readChunk(chunk);
  }
  if (rest.length > 0) {
    readLine(rest);
  }

  if (!seen.trailer) {
    throw new CotahistFetchError(`COTAHIST file for ${String(year)} is incomplete`);
  }
  return bySession;
}

export async function fetchCashLinesBySession(
  year: number,
  range: { from: string; to: string },
  fetchImpl: typeof fetch = fetch,
  timeoutMs = YEARLY_TIMEOUT_MS,
): Promise<Map<string, string[]>> {
  try {
    return await readCashLines(year, range, fetchImpl, AbortSignal.timeout(timeoutMs));
  } catch (error) {
    throw downloadFailure(error, String(year));
  }
}
