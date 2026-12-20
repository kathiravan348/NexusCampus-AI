import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mockRoutes, mockRoutesJson } from "./routes";

const EXPORTED = path.resolve(__dirname, "../../../../../backend/tests/parity/mock_routes.json");

describe("Stage 4–6 mock route export", () => {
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

  it.each([
    ["m37", "M37", "GET", "/diary-entries"],
    ["m38", "M38", "GET", "/support-plans"],
    ["m39", "M39", "GET", "/catalogue-records"],
    ["m39-circulation", "M39", "POST", "/loans"],
    ["m40", "M40", "GET", "/test-series"],
    ["m40-doubts", "M40", "POST", "/doubts/{id}/answers"],
    ["m41", "M41", "GET", "/catalogue-courses"],
    ["m41-bookings", "M41", "POST", "/session-bookings"],
    ["m42", "M42", "GET", "/program-requirements"],
    ["m42-decisions", "M42", "POST", "/elective-registrations/{id}/decision"],
    ["m43", "M43", "GET", "/store-products"],
    ["m43-store", "M43", "POST", "/store-products/{id}/publish"],
    ["m44", "M44", "GET", "/surveys"],
    ["m44-answers", "M44", "GET", "/surveys/answered"],
    ["m45", "M45", "GET", "/issued-credentials"],
    ["m45-writes", "M45", "GET", "/issued-credentials/hidden"],
    ["m46", "M46", "GET", "/engagement"],
    ["m91", "M91", "GET", "/portfolios"],
  ] as const)("includes a route from %s.ts", (_file, module, method, path) => {
    expect(mockRoutes()).toContainEqual({ module, method, path });
  });

  // Stage 5 (NEX-459): every module's read file and write file(s) register routes.
  it.each([
    "M47",
    "M48",
    "M49",
    "M50",
    "M51",
    "M57",
    "M58",
    "M59",
    "M63",
    "M71",
    "M72",
    "M87",
    "M88",
    "M89",
    "M90",
  ] as const)("includes Stage 5 reads and writes from %s", (module) => {
    const methods = new Set(mockRoutes([module]).map(({ method }) => method));
    expect(methods).toContain("GET");
    expect(methods).toContain("POST");
  });

  it.each([
    "M60",
    "M85",
    "M61",
    "M62",
    "M56",
    "M54",
    "M55",
    "M52",
    "M53",
    "M64",
    "M65",
    "M66",
    "M67",
    "M68",
    "M69",
    "M70",
  ] as const)("includes Stage 6 reads and writes from %s", (module) => {
    const methods = new Set(mockRoutes([module]).map(({ method }) => method));
    expect(methods).toContain("GET");
    expect(methods).toContain("POST");
  });

  it("includes health file API routes", () => {
    expect(mockRoutes(["M61"])).toEqual(
      expect.arrayContaining([
        { module: "M61", method: "POST", path: "/health-files/uploads" },
        { module: "M61", method: "POST", path: "/health-files/{id}/complete" },
        { module: "M61", method: "GET", path: "/health-files/{id}/file" },
      ]),
    );
  });

  it.each([
    ["M66", "/trip-consent-files"],
    ["M67", "/placement-files"],
    ["M69", "/international-files"],
  ] as const)("includes file API routes from %s", (module, path) => {
    expect(mockRoutes([module])).toEqual(
      expect.arrayContaining([
        { module, method: "POST", path: `${path}/uploads` },
        { module, method: "POST", path: `${path}/{id}/complete` },
        { module, method: "GET", path: `${path}/{id}/file` },
      ]),
    );
  });

  it("normalizes paths and includes the M33 learner-attempt routes", () => {
    expect(mockRoutes(["M33"])).toContainEqual({
      module: "M33",
      method: "PUT",
      path: "/attempts/{id}/responses/{itemId}",
    });
  });
});
