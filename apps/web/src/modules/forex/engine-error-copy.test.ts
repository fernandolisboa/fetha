import { describe, expect, it } from "vitest";
import { engineErrorCodes, type EngineErrorCode } from "@fetha/engine";

import { engineErrorCopy } from "./engine-error-copy";

const MAPPED_PATHS = [
  "config.strategy.definition",
  "config.period",
  "config.instrument",
  "config.initialCapital",
  "view",
];

describe("engineErrorCopy", () => {
  it.each(MAPPED_PATHS)("maps the %s path to fixed pt-BR copy", (path) => {
    const copy = engineErrorCopy("invalid_input", path);
    expect(copy).not.toHaveLength(0);
    expect(copy).not.toContain(path);
  });

  it("maps an unmapped invalid_input path to the generic line", () => {
    expect(engineErrorCopy("invalid_input", "config.someNewField")).toBe(
      "Não foi possível calcular",
    );
  });

  it("maps every engine error code to copy", () => {
    for (const code of engineErrorCodes) {
      expect(engineErrorCopy(code, null).length).toBeGreaterThan(0);
    }
  });

  it("never echoes a message passed in by a caller, by construction", () => {
    const EXAMPLE_MESSAGE = "some internal driver detail that must never reach a client";
    const codes: EngineErrorCode[] = [...engineErrorCodes];
    const paths = [...MAPPED_PATHS, "config.someNewField", "unknown.path"];
    for (const code of codes) {
      for (const path of paths) {
        expect(engineErrorCopy(code, path)).not.toContain(EXAMPLE_MESSAGE);
      }
    }
  });
});
