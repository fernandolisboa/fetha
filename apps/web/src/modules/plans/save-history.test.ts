import { describe, expect, it } from "vitest";

import { emptySaveHistory, recordFailed, recordSaved, saveViewFor } from "./save-history";

describe("save history", () => {
  it("starts with nothing saved and no error", () => {
    expect(saveViewFor(emptySaveHistory<string, string>(), "a")).toEqual({
      kind: "unsaved",
      error: null,
      savedBefore: false,
    });
  });

  it("shows a version as saved only while that version is on screen", () => {
    const history = recordSaved(emptySaveHistory<string, string>(), "a", "op-1");

    expect(saveViewFor(history, "a")).toEqual({ kind: "saved", saved: "op-1" });
    expect(saveViewFor(history, "b")).toEqual({
      kind: "unsaved",
      error: null,
      savedBefore: true,
    });
  });

  it("keeps every saved version, so going back to one never saves it twice", () => {
    const history = recordSaved(
      recordSaved(emptySaveHistory<string, string>(), "a", "op-1"),
      "b",
      "op-2",
    );

    expect(saveViewFor(history, "a")).toEqual({ kind: "saved", saved: "op-1" });
    expect(saveViewFor(history, "b")).toEqual({ kind: "saved", saved: "op-2" });
  });

  it("ties an error to the version that was sent", () => {
    const history = recordFailed(emptySaveHistory<string, string>(), "a", "boom");

    expect(saveViewFor(history, "a")).toEqual({
      kind: "unsaved",
      error: "boom",
      savedBefore: false,
    });
    expect(saveViewFor(history, "b")).toEqual({
      kind: "unsaved",
      error: null,
      savedBefore: false,
    });
  });

  it("drops the error once that version saves", () => {
    const failed = recordFailed(emptySaveHistory<string, string>(), "a", "boom");

    expect(recordSaved(failed, "a", "op-1").failed).toBeNull();
    expect(recordSaved(failed, "b", "op-2").failed).toEqual({ fingerprint: "a", error: "boom" });
  });
});
