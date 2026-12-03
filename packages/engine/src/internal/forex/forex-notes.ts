import type { SessionDate } from "@fetha/contracts";
import { noteCodes, type Note, type NoteCode } from "../../api";

export const SPREAD_NOT_MODELED_NOTE: Note = {
  code: "spread_not_modeled",
  message:
    "no two-sided quote prices the pair and the instrument sets no spread; risk and reward leave the spread out",
};

export const SWAP_NOT_MODELED_NOTE: Note = {
  code: "swap_not_modeled",
  message: "the instrument sets no swap rates; overnight financing is left out",
};

export function stalePriceNote(pair: string, session: SessionDate): Note {
  return {
    code: "stale_price",
    message: `${pair}: priced from session ${session}, and a later forex session has closed since`,
  };
}

export function staleBookingNote(pair: string): Note {
  return {
    code: "stale_price",
    message: `${pair}: at least one rollover booking read a price from a session that had already been followed by a closed one`,
  };
}

export function noPriceNote(pair: string): Note {
  return { code: "no_market_price", message: `${pair}: no visible price` };
}

export function noConversionNote(pair: string, account: string): Note {
  return {
    code: "no_market_price",
    message: `${pair}: no visible price converts its quote currency to ${account}`,
  };
}

export function noBookingPriceNote(pair: string): Note {
  return {
    code: "no_market_price",
    message: `${pair}: a rollover booking had no visible price or conversion at its rollover; the swap is unknown`,
  };
}

function codeRank(code: NoteCode): number {
  return noteCodes.indexOf(code);
}

export function orderedNotes(notes: readonly Note[]): Note[] {
  const seen = new Set<string>();
  const unique = notes.filter((note) => {
    const key = `${note.code}|${note.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.sort((a, b) => codeRank(a.code) - codeRank(b.code));
}

// ADR-0088 section 6: the artifact carries one note per distinct code found on its operations.
export function rolledUpNotes(
  operations: readonly { id: string; notes: readonly Note[] }[],
): Note[] {
  return noteCodes.flatMap((code) => {
    const ids = operations.filter((op) => op.notes.some((n) => n.code === code)).map((op) => op.id);
    if (ids.length === 0) return [];
    const message =
      ids.length === 1
        ? `operation ${ids.join(", ")} carries ${code}; see its own notes`
        : `operations ${ids.join(", ")} carry ${code}; see their own notes`;
    return [{ code, message }];
  });
}
