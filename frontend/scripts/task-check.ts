import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSequence } from "./time-run.ts";

/**
 * `pnpm task:check` (D194, NEX-537): the per-task check. Format, lint and typecheck as `review:check`, then Vitest
 * only for the apps and packages the branch changed since its merge base with `NEXUS_CHECK_BASE` (default `main`),
 * then the build only when a change can affect it. The full `review:check` runs on `main` after merge.
 */

export const FULL_STEPS = [
  "check:format",
  "check:lint",
  "check:typecheck",
  "check:test",
  "build:all=build",
] as const;

const BUILD_PREFIXES = ["frontend/apps/", "frontend/packages/ui-", "frontend/packages/i18n/"];

function affectsBuild(file: string): boolean {
  return (
    BUILD_PREFIXES.some((prefix) => file.startsWith(prefix)) ||
    file.endsWith("vite.config.ts") ||
    file.endsWith("package.json") ||
    file === "frontend/pnpm-lock.yaml"
  );
}

/**
 * Vitest path filters (relative to `frontend/`) for the changed files: one per changed app or package, `scripts/`
 * for harness scripts. `null` = run every test (a root config, setup or lockfile changed). A package-level filter,
 * not `vitest --changed`: nearly every test imports the `@nexus/contracts` barrel, so the import graph selects
 * almost all of them. Dependents in other packages are covered by typecheck here and the full run on `main`.
 */
export function testFilters(changedFiles: readonly string[]): string[] | null {
  const filters = new Set<string>();
  for (const file of changedFiles) {
    if (!file.startsWith("frontend/")) continue;
    const parts = file.slice("frontend/".length).split("/");
    if ((parts[0] === "apps" || parts[0] === "packages") && parts.length > 2) {
      filters.add(`${parts[0]}/${parts[1]}/`);
    } else if (parts[0] === "scripts") {
      filters.add("scripts/");
    } else if (parts[0] !== "e2e" && !file.endsWith(".md")) {
      return null;
    }
  }
  return [...filters].sort();
}

/** The steps for a set of changed files (repo-relative, `/`-separated). Pure: no git, no I/O. */
export function planSteps(changedFiles: readonly string[]): string[] {
  const steps = ["check:format", "check:lint", "check:typecheck"];
  const filters = testFilters(changedFiles);
  if (filters === null) steps.push("check:test");
  else if (filters.length > 0) steps.push("check:test:changed");
  if (changedFiles.some(affectsBuild)) steps.push("build:all=build");
  return steps;
}

function git(args: readonly string[], cwd: string): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr.trim()}`);
  return result.stdout;
}

/** Merge base with the base branch and every file changed since then, committed, uncommitted or untracked. */
export function changedSince(base: string, cwd: string): { files: string[] } {
  const root = git(["rev-parse", "--show-toplevel"], cwd).trim();
  const mergeBase = git(["merge-base", base, "HEAD"], root).trim();
  const committed = git(["diff", "--name-only", mergeBase], root).split("\n");
  const pending = git(["status", "--porcelain", "--untracked-files=all"], root)
    .split("\n")
    .map((line) => line.slice(3).split(" -> ").pop() ?? "");
  const files = [...new Set([...committed, ...pending].map((f) => f.trim()).filter(Boolean))];
  return { files };
}

export async function main(): Promise<number> {
  const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const base = process.env["NEXUS_CHECK_BASE"] ?? "main";
  let steps: string[];
  let filters: string[] = [];
  try {
    const changed = changedSince(base, cwd);
    steps = planSteps(changed.files);
    console.log(
      `[task:check] ${changed.files.length} files changed since ${base}: ${steps.join(", ")}`,
    );
    filters = testFilters(changed.files) ?? [];
  } catch (error) {
    console.warn(
      `[task:check] cannot diff against ${base}, running the full review:check steps (${String(error)})`,
    );
    steps = [...FULL_STEPS];
  }
  const command = (script: string): string =>
    script === "check:test:changed"
      ? `pnpm run ${script} ${filters.join(" ")}`
      : `pnpm run ${script}`;
  return (await runSequence("task:check", "task:check", steps, { cwd, command })).exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(2);
    },
  );
}
