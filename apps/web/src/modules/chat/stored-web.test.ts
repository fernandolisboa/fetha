import { describe, expect, it } from "vitest";

import { parseStoredWebSearches, storedWebSearchSchema } from "./stored-web";

const source = {
  id: "w1",
  url: "https://b3.com.br/a",
  site: "b3.com.br",
  title: "a\u0000b\ud800",
  updatedAt: null,
  passages: ["c\u0000"],
  notes: [],
};

describe("stored web searches", () => {
  it("keeps only text Postgres takes", () => {
    const parsed = storedWebSearchSchema.parse({ query: "q\u0000", sources: [source] });
    expect(parsed.query).toBe("q");
    expect(parsed.sources[0]).toMatchObject({ title: "ab\ufffd", passages: ["c"] });
  });

  it("leaves out an entry of another shape", () => {
    expect(
      parseStoredWebSearches([
        { query: "q", sources: [] },
        { query: "q", sources: [], extra: true },
        { query: "q", sources: [{ ...source, url: "http://b3.com.br" }] },
      ]),
    ).toEqual([{ query: "q", sources: [] }]);
    expect(parseStoredWebSearches(null)).toEqual([]);
  });
});
