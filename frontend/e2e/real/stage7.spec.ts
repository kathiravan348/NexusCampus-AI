import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, SKIP_REASON } from "./helpers";
import { checkMenuScreens, checkTabs, stagePaths } from "./screens";

/** Stage 7 modules: M73–M82. */
const STAGE7_MODULES = /^M(7[3-9]|8[0-2])$/;
const PERSONAS = [
  { role: "admin", email: ADMIN_EMAIL },
  { role: "teacher", email: process.env["NEXUS_E2E_TEACHER_EMAIL"] ?? "" },
  { role: "learner", email: process.env["NEXUS_E2E_LEARNER_EMAIL"] ?? "" },
  { role: "guardian", email: process.env["NEXUS_E2E_GUARDIAN_EMAIL"] ?? "" },
].filter(({ email }) => email);

test.skip(MISSING_CREDENTIALS, SKIP_REASON);

test("@real stage 7: M73–M82 screens on real data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE7_MODULES);
  const visited = new Set<string>();
  for (const { role, email } of PERSONAS) {
    await test.step(`${role} menu screens`, async () => {
      const seen = await checkMenuScreens(browser, baseURL ?? "", role, email, paths, {
        requireScreens: false,
        stage: "Stage 7",
      });
      for (const path of seen) visited.add(path);
    });
  }
  test.info().annotations.push({
    type: "stage7-screens",
    description: [...visited].sort().join("\n"),
  });
  expect(visited.size, "No Stage 7 menu screens visited").toBeGreaterThan(0);
});

test("@real stage 7: every tab loads its data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE7_MODULES);
  const { opened, failed } = await checkTabs(browser, baseURL ?? "", ADMIN_EMAIL, paths);
  test.info().annotations.push({ type: "stage7-tabs", description: opened.join("\n") });
  expect(failed).toEqual([]);
});
