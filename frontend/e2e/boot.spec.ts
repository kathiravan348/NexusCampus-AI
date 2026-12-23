import { expect, test, type Page } from "@playwright/test";

/** The browser sometimes drops the app's start script; the page then reloads once by itself (D282). */
async function dropStartScript(page: Page, whenLoad: (load: number) => boolean) {
  const seen = { loads: 0 };
  page.on("request", (request) => {
    if (request.isNavigationRequest()) seen.loads++;
  });
  await page.route(/\/assets\/index-[^/]+\.js$/, (route) =>
    whenLoad(seen.loads) ? route.abort("aborted") : route.continue(),
  );
  return seen;
}

test("boot: the app opens although its start script was dropped", async ({ page }) => {
  const seen = await dropStartScript(page, (load) => load === 1);
  await page.goto("/sign-in");
  await expect(page.getByRole("heading").first()).toBeVisible();
  expect(seen.loads).toBe(2);
  expect(await page.evaluate(() => sessionStorage.getItem("nexus.boot.retried"))).toBeNull();
});

test("boot: the page does not reload again and again", async ({ page }) => {
  const seen = await dropStartScript(page, () => true);
  await page.goto("/sign-in").catch(() => undefined);
  await expect.poll(() => seen.loads).toBe(2);
  await page.waitForTimeout(2000);
  expect(seen.loads).toBe(2);
});
