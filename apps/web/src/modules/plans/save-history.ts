export type SaveHistory<Saved, Failure> = {
  saved: ReadonlyMap<string, Saved>;
  failed: { fingerprint: string; error: Failure } | null;
};

export type SaveView<Saved, Failure> =
  | { kind: "saved"; saved: Saved }
  | { kind: "unsaved"; error: Failure | null; savedBefore: boolean };

export function emptySaveHistory<Saved, Failure>(): SaveHistory<Saved, Failure> {
  return { saved: new Map(), failed: null };
}

export function recordSaved<Saved, Failure>(
  history: SaveHistory<Saved, Failure>,
  fingerprint: string,
  saved: Saved,
): SaveHistory<Saved, Failure> {
  return {
    saved: new Map(history.saved).set(fingerprint, saved),
    failed: history.failed?.fingerprint === fingerprint ? null : history.failed,
  };
}

export function recordFailed<Saved, Failure>(
  history: SaveHistory<Saved, Failure>,
  fingerprint: string,
  error: Failure,
): SaveHistory<Saved, Failure> {
  return { saved: history.saved, failed: { fingerprint, error } };
}

export function saveViewFor<Saved, Failure>(
  history: SaveHistory<Saved, Failure>,
  fingerprint: string,
): SaveView<Saved, Failure> {
  const saved = history.saved.get(fingerprint);
  if (saved !== undefined) return { kind: "saved", saved };
  return {
    kind: "unsaved",
    error: history.failed?.fingerprint === fingerprint ? history.failed.error : null,
    savedBefore: history.saved.size > 0,
  };
}
