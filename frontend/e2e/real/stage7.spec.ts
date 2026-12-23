import { expect, test } from "@playwright/test";
import { expectScreenReady, menuPaths, withFreshPage } from "../helpers";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, realSignIn, SKIP_REASON } from "./helpers";
import { checkMenuScreens, stagePaths } from "./screens";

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

/** The admin opens every tab of every Stage 7 screen; no request of a tab may fail. */
test("@real stage 7: every tab loads its data", async ({ browser, baseURL }) => {
  test.setTimeout(15 * 60_000);
  const paths = await stagePaths(STAGE7_MODULES);
  const opened: string[] = [];
  const problems = await withFreshPage(browser, { baseURL: baseURL ?? "" }, async (page) => {
    const failed: string[] = [];
    let screen = "";
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (screen && pathname.startsWith("/api/") && response.status() >= 400) {
        // An installation that never met Nexus Control has no status; one without a stated location has no report.
        if (response.status() === 404 && /trust\/(status|residency-report)$/.test(pathname)) return;
        failed.push(`${screen} → ${response.status()} ${response.request().method()} ${pathname}`);
      }
    });
    await realSignIn(page, ADMIN_EMAIL);
    for (const path of (await menuPaths(page)).filter((item) => paths.has(item))) {
      screen = path;
      await page.goto(path);
      await expectScreenReady(page);
      const tabs = page.locator("#main-content").getByRole("tab");
      for (let index = 0; index < (await tabs.count()); index += 1) {
        const tab = tabs.nth(index);
        screen = `${path} [${await tab.innerText()}]`;
        await tab.click();
        await page.waitForLoadState("networkidle");
        await expect(page.locator("#main-content [aria-busy=true]")).toHaveCount(0);
        const alerts = await page.locator("#main-content [role=alert]").allInnerTexts();
        for (const alert of alerts) failed.push(`${screen} shows: ${alert}`);
        opened.push(screen);
      }
    }
    return failed;
  });
  test.info().annotations.push({ type: "stage7-tabs", description: opened.join("\n") });
  expect(problems).toEqual([]);
});
