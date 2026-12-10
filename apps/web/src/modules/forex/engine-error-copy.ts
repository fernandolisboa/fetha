import type { EngineErrorCode } from "@fetha/engine";

// docs/adr/0090 section 11: an engine error's own `message` never reaches a response. A fixed
// copy per `code`, refined for `invalid_input` by the first segment of its `path`; anything not
// mapped below falls back to the generic line.
const PATH_PREFIX_COPY: Record<string, string> = {
  "config.strategy.definition": "Esta estratégia passa do limite de cálculo de um teste",
  "config.period": "Período longo demais para um teste",
  "config.instrument": "Configuração do par incompleta (spread, swap ou margem)",
  "config.initialCapital": "O capital não comporta esta operação",
  view: "Os dados deste par estão inconsistentes; busque de novo",
};

const GENERIC = "Não foi possível calcular";

const CODE_COPY: Record<EngineErrorCode, string> = {
  invalid_input: GENERIC,
  unsupported: GENERIC,
  missing_instrument: GENERIC,
  insufficient_data: GENERIC,
  no_series_matches: GENERIC,
  degenerate_strikes: GENERIC,
  unsizeable: "O capital e o risco não compram o lote mínimo",
  checkpoint_mismatch: GENERIC,
};

function pathPrefixOf(path: string): string | null {
  const segment = path.split(".").slice(0, 2).join(".");
  if (segment in PATH_PREFIX_COPY) return segment;
  const first = path.split(".")[0];
  return first !== undefined && first in PATH_PREFIX_COPY ? first : null;
}

// Never pass an engine `message` through this function: it is logged server-side only
// (docs/adr/0090 section 11), and every return value here is a fixed, already-translated line.
export function engineErrorCopy(code: EngineErrorCode, path: string | null): string {
  if (code === "invalid_input" && path !== null) {
    const prefix = pathPrefixOf(path);
    if (prefix !== null) return PATH_PREFIX_COPY[prefix] ?? GENERIC;
  }
  return CODE_COPY[code];
}
