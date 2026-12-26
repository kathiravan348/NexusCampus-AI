import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, SKIP_REASON } from "./helpers";
import { checkMenuScreens, checkTabs, stagePaths } from "./screens";

/** The modules of the connected campus: M17, M25, M52, M60, M64–M66, M75, M80, M85. */
const STAGE9_MODULES = /^M(17|25|52|60|6[4-6]|75|80|85)$/;
const PERSONAS = [
  { role: "admin", email: ADMIN_EMAIL },
  { role: "teacher", email: process.env["NEXUS_E2E_TEACHER_EMAIL"] ?? "" },
  { role: "learner", email: process.env["NEXUS_E2E_LEARNER_EMAIL"] ?? "" },
  { role: "guardian", email: process.env["NEXUS_E2E_GUARDIAN_EMAIL"] ?? "" },
].filter(({ email }) => email);

test.skip(MISSING_CREDENTIALS, SKIP_REASON);

test("@real stage 9: connected campus screens on real data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE9_MODULES);
  const visited = new Set<string>();
  for (const { role, email } of PERSONAS) {
    await test.step(`${role} menu screens`, async () => {
      const seen = await checkMenuScreens(browser, baseURL ?? "", role, email, paths, {
        stage: "Stage 9",
      });
      for (const path of seen) visited.add(path);
    });
  }
  test.info().annotations.push({
    type: "stage9-screens",
    description: [...visited].sort().join("\n"),
  });
  expect(visited.size, "No Stage 9 menu screens visited").toBeGreaterThan(0);
});

test("@real stage 9: every tab loads its data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE9_MODULES);
  const { opened, failed } = await checkTabs(browser, baseURL ?? "", ADMIN_EMAIL, paths);
  test.info().annotations.push({ type: "stage9-tabs", description: opened.join("\n") });
  expect(failed).toEqual([]);
});
