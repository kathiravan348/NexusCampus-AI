import { describe, expect, it } from "vitest";
import { planSteps, testFilters } from "./task-check.ts";

const BASE = ["check:format", "check:lint", "check:typecheck"];

describe("testFilters (D194)", () => {
  it("names each changed app or package once", () => {
    expect(
      testFilters([
        "frontend/packages/contracts/src/sports.ts",
        "frontend/packages/contracts/src/index.ts",
        "frontend/apps/campus/src/App.tsx",
        "frontend/scripts/task-check.ts",
        "docs/CONTRACTS.md",
      ]),
    ).toEqual(["apps/campus/", "packages/contracts/", "scripts/"]);
  });

  it("runs every test when a root config or the lockfile changes", () => {
    expect(testFilters(["frontend/vitest.config.ts"])).toBeNull();
    expect(testFilters(["frontend/pnpm-lock.yaml"])).toBeNull();
    expect(testFilters(["frontend/package.json"])).toBeNull();
  });

  it("ignores e2e specs and frontend docs", () => {
    expect(testFilters(["frontend/e2e/personas.spec.ts", "frontend/README.md"])).toEqual([]);
  });
});

describe("planSteps (D194)", () => {
  it("runs the changed package's tests but no build for a contracts-only change", () => {
    expect(planSteps(["frontend/packages/contracts/src/sports.ts", "docs/CONTRACTS.md"])).toEqual([
      ...BASE,
      "check:test:changed",
    ]);
  });

  it("builds when an app changes", () => {
    expect(planSteps(["frontend/apps/campus/src/modules/m65/Sports.tsx"])).toEqual([
      ...BASE,
      "check:test:changed",
      "build:all=build",
    ]);
  });

  it("builds when a UI package or i18n changes", () => {
    expect(planSteps(["frontend/packages/ui-core/src/Button.tsx"])).toContain("build:all=build");
    expect(planSteps(["frontend/packages/i18n/src/en.json"])).toContain("build:all=build");
  });

  it("runs every test and builds when the lockfile changes", () => {
    expect(planSteps(["frontend/pnpm-lock.yaml"])).toEqual([
      ...BASE,
      "check:test",
      "build:all=build",
    ]);
    expect(planSteps(["frontend/packages/mocks/package.json"])).toContain("build:all=build");
  });

  it("runs no tests and no build for a backend-only change", () => {
    expect(
      planSteps(["backend/src/nexus/devtools/check.py", "docs/tasks/stage-6/NEX-538.md"]),
    ).toEqual(BASE);
  });
});
