import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, SKIP_REASON } from "./helpers";
import { checkMenuScreens, stagePaths } from "./screens";

/** Stage 5 modules: M47–M51, M57–M59, M63, M71, M72, M87–M90. */
const STAGE5_MODULES = /^M(4[7-9]|5[01]|5[7-9]|63|7[12]|8[7-9]|90)$/;
const PERSONAS = [
  { role: "admin", email: ADMIN_EMAIL },
  { role: "teacher", email: process.env["NEXUS_E2E_TEACHER_EMAIL"] ?? "" },
  { role: "learner", email: process.env["NEXUS_E2E_LEARNER_EMAIL"] ?? "" },
  { role: "guardian", email: process.env["NEXUS_E2E_GUARDIAN_EMAIL"] ?? "" },
].filter(({ email }) => email);

test.skip(MISSING_CREDENTIALS, SKIP_REASON);

test("@real stage 5: M47–M51, M57–M59, M63, M71, M72, M87–M90 screens on real data", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE5_MODULES);
  const visited = new Set<string>();
  for (const { role, email } of PERSONAS) {
    await test.step(`${role} menu screens`, async () => {
      const seen = await checkMenuScreens(browser, baseURL ?? "", role, email, paths, {
        requireScreens: false,
        stage: "Stage 5",
      });
      for (const path of seen) visited.add(path);
    });
  }
  test.info().annotations.push({
    type: "stage5-screens",
    description: [...visited].sort().join("\n"),
  });
  expect(visited.size, "No Stage 5 menu screens visited").toBeGreaterThan(0);
});
