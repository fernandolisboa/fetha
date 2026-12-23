import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { replayInstrumentsRegistry } from "./replay";
import { instrumentsTable } from "./table-test-support";

const sample = path.join(import.meta.dirname, "fixtures", "instruments-sample.json");
const e2eRecordings = path.join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "..",
  "e2e",
  "fixtures",
  "b3-instruments",
);
const emptyTable = JSON.stringify(
  instrumentsTable(
    "RptDt TckrSymb Asst SctyCtgyNm XprtnDt ISIN OptnTp ExrcPric OptnStyle PricFctr",
  ),
);

describe("replayInstrumentsRegistry", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "recorded-instruments-"));
    await copyFile(sample, path.join(directory, "2026-09-08.json"));
    await writeFile(path.join(directory, "2026-09-18.json"), emptyTable);
    await writeFile(path.join(directory, "notes.txt"), "not a recording");
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("replays the session's own recording", async () => {
    const registry = await replayInstrumentsRegistry(directory, "2026-09-08");
    expect(registry.series).toHaveLength(13);
  });

  it("replays the newest recording before a session that has none", async () => {
    expect((await replayInstrumentsRegistry(directory, "2026-09-17")).series).toHaveLength(13);
    expect((await replayInstrumentsRegistry(directory, "2026-10-14")).series).toHaveLength(0);
  });

  it("fails for a session older than every recording", async () => {
    await expect(replayInstrumentsRegistry(directory, "2026-09-04")).rejects.toThrow(
      "no instruments registry recorded on or before 2026-09-04",
    );
  });
});

describe("the e2e recordings", () => {
  // 2026-09-08 could not be downloaded again when ITUB4, BBAS3 and BBDC4 were added (#378).
  const underlyingsBySession = {
    "2026-09-08": ["PETR4"],
    "2026-09-09": ["BBAS3", "BBDC4", "ITUB4", "PETR4"],
    "2026-09-18": ["BBAS3", "BBDC4", "ITUB4", "PETR4"],
  };

  it.each(Object.entries(underlyingsBySession))(
    "%s parses whole, only its recorded underlyings, with the monthly expiry the portfolio spec settles",
    async (session, underlyings) => {
      const { series, skipped } = await replayInstrumentsRegistry(e2eRecordings, session);
      expect(skipped).toBe(0);
      expect(series.length).toBeGreaterThan(3000);
      expect(new Set(series.map((row) => row.underlying))).toEqual(new Set(underlyings));
      expect(new Set(series.map((row) => row.asOf))).toEqual(new Set([session]));
      expect(series.some((row) => row.underlying === "PETR4" && row.expiry === "2026-09-18")).toBe(
        true,
      );
    },
  );
});
