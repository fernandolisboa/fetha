export type SaveHistory<Saved> = {
  saved: ReadonlyMap<string, Saved>;
  failed: { fingerprint: string; error: string } | null;
};

export type SaveView<Saved> =
  { kind: "saved"; saved: Saved } | { kind: "unsaved"; error: string | null; savedBefore: boolean };

export function emptySaveHistory<Saved>(): SaveHistory<Saved> {
  return { saved: new Map(), failed: null };
}

export function recordSaved<Saved>(
  history: SaveHistory<Saved>,
  fingerprint: string,
  saved: Saved,
): SaveHistory<Saved> {
  return {
    saved: new Map(history.saved).set(fingerprint, saved),
    failed: history.failed?.fingerprint === fingerprint ? null : history.failed,
  };
}

export function recordFailed<Saved>(
  history: SaveHistory<Saved>,
  fingerprint: string,
  error: string,
): SaveHistory<Saved> {
  return { saved: history.saved, failed: { fingerprint, error } };
}

export function saveViewFor<Saved>(
  history: SaveHistory<Saved>,
  fingerprint: string,
): SaveView<Saved> {
  const saved = history.saved.get(fingerprint);
  if (saved !== undefined) return { kind: "saved", saved };
  return {
    kind: "unsaved",
    error: history.failed?.fingerprint === fingerprint ? history.failed.error : null,
    savedBefore: history.saved.size > 0,
  };
}
