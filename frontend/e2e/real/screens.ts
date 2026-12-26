import { expect, type Browser, type Page } from "@playwright/test";
import { expectScreenReady, menuPaths, withFreshPage } from "../helpers";
import { realSignIn } from "./helpers";

const FAILED_TEXT =
  /could(?: not|n't) (?:load|be loaded)|failed to load|unable to load|something went wrong|no access|access denied/i;

/** Menu paths of the campus modules whose id matches `moduleIds`. */
export async function stagePaths(moduleIds: RegExp): Promise<Set<string>> {
  // The scripts typecheck has JSX disabled. Load the registry at runtime and leave its page loaders idle.
  const registryPath = "../../apps/campus/src/app/modules.ts";
  const { MODULES } = (await import(registryPath)) as {
    MODULES: readonly { moduleId: string; path: string }[];
  };
  return new Set(
    MODULES.filter(({ moduleId }) => moduleIds.test(moduleId)).map(({ path }) => `/${path}`),
  );
}

/** The menu screens in `paths`. The menu follows the rights of the person, so it can be drawn after the page itself. */
async function stageMenu(page: Page, paths: ReadonlySet<string>, missing: string) {
  const read = async () => (await menuPaths(page)).filter((path) => paths.has(path));
  await expect.poll(async () => (await read()).length, missing).toBeGreaterThan(0);
  return read();
}

/**
 * Signs `email` in and opens every menu screen in `paths`. Fails on an `/api` response ≥ 500, a `403` on a screen
 * the menu offered, or a visible error state. Returns the screens visited.
 */
export async function checkMenuScreens(
  browser: Browser,
  baseURL: string,
  role: string,
  email: string,
  paths: ReadonlySet<string>,
  { requireScreens = true, stage = "Stage 4" }: { requireScreens?: boolean; stage?: string } = {},
): Promise<string[]> {
  return withFreshPage(browser, { baseURL }, async (page) => {
    const problems: string[] = [];
    let screen: string | undefined;
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (!pathname.startsWith("/api/")) return;
      const status = response.status();
      if (status >= 500 || (status === 403 && screen)) {
        problems.push(
          `${screen ?? "Sign-in"} → ${status} ${response.request().method()} ${pathname}`,
        );
      }
    });

    await realSignIn(page, email);
    const visible = requireScreens
      ? await stageMenu(page, paths, `No matching ${stage} menu screens for ${role}`)
      : (await menuPaths(page)).filter((path) => paths.has(path));
    for (const path of visible) {
      screen = path;
      await page.goto(path);
      await expectScreenReady(page);
      await expect(page).toHaveURL((url) => url.pathname === path);

      const states = page
        .locator("#main-content")
        .locator("h1, h2, h3, [role=alert]")
        .filter({ visible: true });
      for (const message of await states.allInnerTexts()) {
        const failure = FAILED_TEXT.exec(message)?.[0];
        if (failure) problems.push(`${path} shows: ${failure}`);
      }
    }
    expect(problems, `${role}: problems on real data`).toEqual([]);
    return visible;
  });
}

/** `email` opens every tab of every screen in `paths`: the tabs opened, and each failed request or error shown. */
export async function checkTabs(
  browser: Browser,
  baseURL: string,
  email: string,
  paths: ReadonlySet<string>,
): Promise<{ opened: string[]; failed: string[] }> {
  const opened: string[] = [];
  const failed: string[] = [];
  await withFreshPage(browser, { baseURL }, async (page) => {
    let screen = "";
    page.on("response", (response) => {
      const { pathname } = new URL(response.url());
      if (screen && pathname.startsWith("/api/") && response.status() >= 400) {
        // An installation that never met Nexus Control has no status; one without a stated location has no report.
        if (response.status() === 404 && /trust\/(status|residency-report)$/.test(pathname)) return;
        failed.push(`${screen} → ${response.status()} ${response.request().method()} ${pathname}`);
      }
    });
    await realSignIn(page, email);
    for (const path of await stageMenu(page, paths, "No menu screen to open tabs on")) {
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
  });
  expect(opened.length, "No tab was opened").toBeGreaterThan(0);
  return { opened, failed };
}
