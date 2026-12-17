import { expect, test } from "@playwright/test";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, SKIP_REASON } from "./helpers";
import { checkMenuScreens, stagePaths } from "./screens";

const TEACHER_EMAIL = process.env["NEXUS_E2E_TEACHER_EMAIL"] ?? "";
const LEARNER_EMAIL = process.env["NEXUS_E2E_LEARNER_EMAIL"] ?? "";
const GUARDIAN_EMAIL = process.env["NEXUS_E2E_GUARDIAN_EMAIL"] ?? "";
const EARLY_YEARS_STAFF_EMAIL = process.env["NEXUS_E2E_EARLY_YEARS_STAFF_EMAIL"] ?? "";
const PERSONAS = [
  { role: "admin", email: ADMIN_EMAIL },
  { role: "teacher", email: TEACHER_EMAIL },
  { role: "learner", email: LEARNER_EMAIL },
] as const;

test.skip(MISSING_CREDENTIALS, SKIP_REASON);

for (const { role, email } of PERSONAS) {
  test(`@real stage 4: ${role} M29–M36 screens on real data`, async ({ browser, baseURL }) => {
    test.skip(
      !TEACHER_EMAIL || !LEARNER_EMAIL,
      "Set NEXUS_E2E_TEACHER_EMAIL and NEXUS_E2E_LEARNER_EMAIL for the admin's Stage 4 demo tenant",
    );
    test.setTimeout(10 * 60_000);
    const paths = await stagePaths(/^M(29|3[0-6])$/);
    await checkMenuScreens(browser, baseURL ?? "", role, email, paths);
  });
}

test("@real stage 4: M37–M46 and M91 screens on real data", async ({ browser, baseURL }) => {
  test.setTimeout(10 * 60_000);
  const paths = await stagePaths(/^M(3[7-9]|4[0-6]|91)$/);
  const visited = new Set<string>();
  const personas = [
    ...PERSONAS,
    { role: "guardian", email: GUARDIAN_EMAIL },
    { role: "early-years staff", email: EARLY_YEARS_STAFF_EMAIL },
  ].filter(({ email }) => email);
  for (const { role, email } of personas) {
    await test.step(`${role} menu screens`, async () => {
      const seen = await checkMenuScreens(browser, baseURL ?? "", role, email, paths, {
        requireScreens: false,
      });
      for (const path of seen) visited.add(path);
    });
  }
  test.info().annotations.push({
    type: "stage4-screens",
    description: [...visited].sort().join("\n"),
  });
  expect(visited.size, "No M37–M46 or M91 menu screens visited").toBeGreaterThan(0);
});
