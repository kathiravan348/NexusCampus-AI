import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, SKIP_REASON } from "./helpers";
import { checkMenuScreens, checkTabs, stagePaths } from "./screens";

/** The modules of the first school year: M01, M02, M09, M12–M23, M47, M54, M74, M86. */
const STAGE8_MODULES = /^M(0[129]|1[2-9]|2[0-3]|47|54|74|86)$/;
const PERSONAS = [
  { role: "admin", email: ADMIN_EMAIL },
  { role: "teacher", email: process.env["NEXUS_E2E_TEACHER_EMAIL"] ?? "" },
  { role: "learner", email: process.env["NEXUS_E2E_LEARNER_EMAIL"] ?? "" },
  { role: "guardian", email: process.env["NEXUS_E2E_GUARDIAN_EMAIL"] ?? "" },
].filter(({ email }) => email);

test.skip(MISSING_CREDENTIALS, SKIP_REASON);

test("@real stage 8: first-year screens on real data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE8_MODULES);
  const visited = new Set<string>();
  for (const { role, email } of PERSONAS) {
    await test.step(`${role} menu screens`, async () => {
      const seen = await checkMenuScreens(browser, baseURL ?? "", role, email, paths, {
        requireScreens: false,
        stage: "Stage 8",
      });
      for (const path of seen) visited.add(path);
    });
  }
  test.info().annotations.push({
    type: "stage8-screens",
    description: [...visited].sort().join("\n"),
  });
  expect(visited.size, "No Stage 8 menu screens visited").toBeGreaterThan(0);
});

test("@real stage 8: every tab loads its data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE8_MODULES);
  const { opened, failed } = await checkTabs(browser, baseURL ?? "", ADMIN_EMAIL, paths);
  test.info().annotations.push({ type: "stage8-tabs", description: opened.join("\n") });
  expect(failed).toEqual([]);
});
