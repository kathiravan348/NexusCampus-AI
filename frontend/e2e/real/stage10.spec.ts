import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, SKIP_REASON } from "./helpers";
import { checkMenuScreens, checkTabs, stagePaths } from "./screens";

/** The modules with a home page, figures at the top, learner leave, reports or cameras of Stage 10. */
const STAGE10_MODULES = /^M(1[2378]|2[015-8]|3[02379]|4[7-9]|5[234578]|6[346]|74|92)$/;
const PERSONAS = [
  { role: "admin", email: ADMIN_EMAIL },
  { role: "teacher", email: process.env["NEXUS_E2E_TEACHER_EMAIL"] ?? "" },
  { role: "learner", email: process.env["NEXUS_E2E_LEARNER_EMAIL"] ?? "" },
  { role: "guardian", email: process.env["NEXUS_E2E_GUARDIAN_EMAIL"] ?? "" },
].filter(({ email }) => email);

test.skip(MISSING_CREDENTIALS, SKIP_REASON);

test("@real stage 10: dashboards, reports and cameras on real data", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE10_MODULES);
  const visited = new Set<string>();
  for (const { role, email } of PERSONAS) {
    await test.step(`${role} menu screens`, async () => {
      const seen = await checkMenuScreens(browser, baseURL ?? "", role, email, paths, {
        stage: "Stage 10",
      });
      for (const path of seen) visited.add(path);
    });
  }
  test.info().annotations.push({
    type: "stage10-screens",
    description: [...visited].sort().join("\n"),
  });
  expect(visited.size, "No Stage 10 menu screens visited").toBeGreaterThan(0);
});

test("@real stage 10: every tab loads its data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE10_MODULES);
  const { opened, failed } = await checkTabs(browser, baseURL ?? "", ADMIN_EMAIL, paths);
  test.info().annotations.push({ type: "stage10-tabs", description: opened.join("\n") });
  expect(failed).toEqual([]);
});
