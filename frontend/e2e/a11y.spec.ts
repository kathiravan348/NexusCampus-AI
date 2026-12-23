import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ADMINS, TENANTS, expectScreenReady, menuPaths, part, setTheme, signInAs } from "./helpers";

const PARTS = 4;

const RUNS = (["light", "dark"] as const).flatMap((theme) =>
  Array.from({ length: PARTS }, (_, index) => ({ theme, index })),
);

/** axe on the home screen and every module screen, light and dark: no serious or critical violations. */
for (const { theme, index } of RUNS) {
  test(`a11y: every screen in ${theme} has no serious or critical axe violations (${index + 1} of ${PARTS})`, async ({
    page,
  }) => {
    // One axe run per menu page; Stage 4 roughly doubled the admin menu (NEX-245).
    test.setTimeout(4 * 60_000);
    await setTheme(page, theme);
    await signInAs(page, TENANTS.littleSteps.id, ADMINS.littleSteps);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const paths = ["/", ...(await menuPaths(page))];

    const found: string[] = [];
    for (const path of part(paths, index, PARTS)) {
      await page.goto(path);
      await expectScreenReady(page);
      const result = await new AxeBuilder({ page }).analyze();
      for (const v of result.violations) {
        if (v.impact !== "serious" && v.impact !== "critical") continue;
        const targets = v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(" "))
          .join(" | ");
        found.push(`${path} [${v.impact}] ${v.id}: ${v.nodes.length} node(s) — ${targets}`);
      }
    }
    expect(found, "serious/critical axe violations").toEqual([]);
  });
}
