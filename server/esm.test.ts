import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Vercel runs these as native ES modules, where a relative import without ".js" crashes the whole API.
describe("serverless imports", () => {
  const files = ["api/index.ts", "server/app.ts", "server/assistant.ts", "server/financial/split.ts", "server/financial/settlement.ts"];
  it.each(files)("%s uses explicit .js extensions", file => {
    const source = readFileSync(join(__dirname, "..", file), "utf8");
    const relative = [...source.matchAll(/from\s+"(\.[^"]+)"/g)].map(m => m[1]);
    for (const path of relative) expect(path).toMatch(/\.js$/);
  });
});
