import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/** Both apps are served from this app's `public` folder. */
it.each(["campus", "control"])("%s runs boot.js before its own script (D282)", (app) => {
  const file = path.join(import.meta.dirname, "..", "..", app, "index.html");
  const html = readFileSync(file, "utf-8");
  expect(html.indexOf('src="/boot.js"')).toBeGreaterThan(-1);
  expect(html.indexOf('src="/boot.js"')).toBeLessThan(html.indexOf('type="module"'));
});
