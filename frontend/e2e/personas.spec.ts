import { expect, test } from "@playwright/test";
import {
  PERSONAS,
  TENANTS,
  demoBanner,
  expectScreenReady,
  menuPaths,
  part,
  rawKeys,
  signInAs,
  watchErrors,
} from "./helpers";

/** Every demo person opens every screen in their menu. Long menus run in parts, side by side (D282). */
for (const [tenantKey, role, userId] of PERSONAS) {
  const tenant = TENANTS[tenantKey];
  const parts = { admin: 4, teacher: 2, guardian: 1, learner: 1 }[role];
  for (let index = 0; index < parts; index++) {
    const name = parts === 1 ? "" : ` (${index + 1} of ${parts})`;
    test(`${tenant.name} ${role}${name}`, async ({ page }) => {
      const errors = watchErrors(page);
      await signInAs(page, tenant.id, userId);
      await expectScreenReady(page);
      await expect(demoBanner(page)).toBeVisible();
      expect(await rawKeys(page), "raw message keys on home").toEqual([]);

      const paths = await menuPaths(page);
      expect(paths.length).toBeGreaterThan(role === "admin" ? 5 : 0);
      for (const path of part(paths, index, parts)) {
        await test.step(path, async () => {
          await page.goto(path);
          await expectScreenReady(page);
          await expect(page).toHaveURL((url) => url.pathname === path);
          await expect(demoBanner(page)).toBeVisible();
          expect(await rawKeys(page), `raw message keys on ${path}`).toEqual([]);
        });
      }
      expect(errors, "console errors").toEqual([]);
    });
  }
}
