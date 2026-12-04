import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mockRoutes, mockRoutesJson } from "./routes";

const EXPORTED = path.resolve(__dirname, "../../../../../backend/tests/parity/mock_routes.json");

describe("mock route export (NEX-300)", () => {
  it("matches the committed backend export (run `bt.cmd keys` to regenerate)", () => {
    expect(readFileSync(EXPORTED, "utf8").replace(/\r\n/g, "\n")).toBe(mockRoutesJson());
  });

  it.each(["M29", "M30", "M31", "M32", "M33", "M34", "M35", "M36"] as const)(
    "includes the registered handlers from %s",
    (module) => {
      const routes = mockRoutes();
      const moduleRoutes = routes.filter((route) => route.module === module);
      expect(moduleRoutes.length).toBeGreaterThan(0);
      expect(mockRoutes([module, module])).toEqual(moduleRoutes);
    },
  );

  it("normalizes paths and includes the M33 learner-attempt routes", () => {
    expect(mockRoutes(["M33"])).toContainEqual({
      module: "M33",
      method: "PUT",
      path: "/attempts/{id}/responses/{itemId}",
    });
  });
});
