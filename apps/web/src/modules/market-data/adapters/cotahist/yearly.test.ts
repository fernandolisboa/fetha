import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { CotahistFetchError } from "./fetch";
import { RECORD_LENGTH } from "./parser";
import { cotahistYearlyFileUrl, fetchCashLinesBySession } from "./yearly";

const RANGE = { from: "2024-01-02", to: "2024-01-03" };

function quotation(date: string, ticker: string, marketType: string, name = "NOME"): string {
  return `01${date}02${ticker.padEnd(12)}${marketType}${name}`.padEnd(RECORD_LENGTH, "0");
}

const header = "00COTAHIST.2024".padEnd(RECORD_LENGTH);
const trailer = "99COTAHIST.2024".padEnd(RECORD_LENGTH);

function latin1(text: string): Uint8Array {
  return Uint8Array.from(Buffer.from(text, "latin1"));
}

function zipOf(lines: Uint8Array[]): Uint8Array {
  const content = Buffer.concat(lines.flatMap((line) => [line, strToU8("\r\n")]));
  return zipSync({ "COTAHIST_A2024.TXT": Uint8Array.from(content) });
}

function fetchOf(zip: Uint8Array, chunkBytes = zip.length): typeof fetch {
  return () => {
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= zip.length) {
          controller.close();
          return;
        }
        controller.enqueue(zip.slice(offset, offset + chunkBytes));
        offset += chunkBytes;
      },
    });
    return Promise.resolve(new Response(body));
  };
}

function streamOf(parts: Uint8Array[], options: { delayFrom?: number; failAt?: number } = {}) {
  const { delayFrom = parts.length, failAt } = options;
  let index = 0;
  return (() => {
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (index === failAt) {
          controller.error(new Error("connection reset"));
          return;
        }
        const part = parts[index];
        if (!part) {
          controller.close();
          return;
        }
        if (index >= delayFrom) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        index += 1;
        controller.enqueue(part);
      },
    });
    return Promise.resolve(new Response(body));
  }) satisfies typeof fetch;
}

function split(bytes: Uint8Array, chunkBytes: number): Uint8Array[] {
  return Array.from({ length: Math.ceil(bytes.length / chunkBytes) }, (_, index) =>
    bytes.slice(index * chunkBytes, (index + 1) * chunkBytes),
  );
}

const petr = quotation("20240102", "PETR4", "010");
const vale = quotation("20240103", "VALE3", "010");

describe("cotahistYearlyFileUrl", () => {
  it("builds the B3 yearly COTAHIST zip URL", () => {
    expect(cotahistYearlyFileUrl(2025)).toBe(
      "https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A2025.ZIP",
    );
  });
});

describe("fetchCashLinesBySession", () => {
  it("keeps only cash-market lines of the sessions in the range, grouped by session", async () => {
    const zip = zipOf(
      [
        header,
        petr,
        quotation("20240102", "PETRA100", "070"),
        quotation("20240102", "PETRM100", "080"),
        quotation("20240102", "PETR4T", "030"),
        vale,
        quotation("20231228", "OLD3", "010"),
        quotation("20240104", "NEW3", "010"),
        trailer,
      ].map(latin1),
    );

    const lines = await fetchCashLinesBySession(2024, RANGE, fetchOf(zip));

    expect(Object.fromEntries(lines)).toEqual({ "2024-01-02": [petr], "2024-01-03": [vale] });
  });

  it("reads lines cut in the middle by chunk boundaries", async () => {
    const many = Array.from({ length: 3000 }, (_, index) =>
      quotation("20240102", `T${String(index)}`, "010"),
    );
    const zip = zipOf([header, ...many, trailer].map(latin1));

    const lines = await fetchCashLinesBySession(2024, RANGE, fetchOf(zip, 101));

    expect(lines.get("2024-01-02")).toEqual(many);
  });

  it("decodes a record B3 wrote in UTF-8 inside the latin1 file at its fixed width", async () => {
    const accented = quotation("20240102", "FRTA3", "010", "OCEÂNI");
    const zip = zipOf([latin1(header), strToU8(accented), latin1(trailer)]);

    const lines = await fetchCashLinesBySession(2024, RANGE, fetchOf(zip));

    expect(lines.get("2024-01-02")).toEqual([accented]);
  });

  it("refuses a file without its trailer", async () => {
    const zip = zipOf([header, petr].map(latin1));

    await expect(fetchCashLinesBySession(2024, RANGE, fetchOf(zip))).rejects.toThrow("incomplete");
  });

  it("refuses a download cut short", async () => {
    const zip = zipOf([header, petr, vale, trailer].map(latin1));

    await expect(fetchCashLinesBySession(2024, RANGE, fetchOf(zip.slice(0, 60)))).rejects.toThrow();
  });

  it("reads the whole file when the bytes after the deflate data arrive later", async () => {
    const zip = zipOf([header, petr, vale, trailer].map(latin1));
    const directory = Buffer.from(zip).indexOf(Buffer.from("PK\x01\x02", "latin1"));
    const parts = [zip.slice(0, directory), ...split(zip.slice(directory), 16)];

    const lines = await fetchCashLinesBySession(2024, RANGE, streamOf(parts, { delayFrom: 1 }));

    expect(Object.fromEntries(lines)).toEqual({ "2024-01-02": [petr], "2024-01-03": [vale] });
  });

  it("reads the same lines whatever the chunk size", async () => {
    const zip = zipOf([header, petr, vale, trailer].map(latin1));

    for (let chunkBytes = 1; chunkBytes <= 120; chunkBytes += 1) {
      const lines = await fetchCashLinesBySession(2024, RANGE, fetchOf(zip, chunkBytes));

      expect(Object.fromEntries(lines)).toEqual({ "2024-01-02": [petr], "2024-01-03": [vale] });
    }
  });

  it("fails when the download breaks midway", async () => {
    const zip = zipOf([header, petr, vale, trailer].map(latin1));

    await expect(
      fetchCashLinesBySession(2024, RANGE, streamOf(split(zip, 40), { failAt: 2 })),
    ).rejects.toThrow("connection reset");
  });

  it("throws CotahistFetchError on a non-ok response", async () => {
    const notFound: typeof fetch = () => Promise.resolve(new Response("", { status: 404 }));

    await expect(fetchCashLinesBySession(2024, RANGE, notFound)).rejects.toThrow(
      CotahistFetchError,
    );
  });
});
