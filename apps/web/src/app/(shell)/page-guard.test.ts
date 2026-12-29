import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const shell = import.meta.dirname;

const segments = readdirSync(shell, { recursive: true, encoding: "utf8" })
  .filter((file) => ["page.tsx", "layout.tsx"].includes(path.basename(file)))
  .map((file) => ({ file, source: readFileSync(path.join(shell, file), "utf8") }));

function onlyRedirects(source: string): boolean {
  return /export default function \w+\(\) \{\s*redirect\([^;]*\);\s*\}/.test(source);
}

describe("the pages and layouts of the shell", () => {
  it("are found", () => {
    expect(segments.length).toBeGreaterThan(20);
    expect(segments.map(({ file }) => file)).toEqual(
      expect.arrayContaining(["layout.tsx", path.join("configuracoes", "layout.tsx")]),
    );
  });

  it.each(segments.filter(({ source }) => !onlyRedirects(source)))(
    "$file sends a signed-out visitor to sign in instead of throwing",
    ({ source }) => {
      expect(source).toMatch(/await requirePageUser\(\)/);
      expect(source).not.toMatch(/\brequireUser\b/);
    },
  );
});
