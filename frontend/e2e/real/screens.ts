import { expect, type Browser } from "@playwright/test";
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
    const visible = (await menuPaths(page)).filter((path) => paths.has(path));
    if (requireScreens) {
      expect(visible.length, `No matching ${stage} menu screens for ${role}`).toBeGreaterThan(0);
    }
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
