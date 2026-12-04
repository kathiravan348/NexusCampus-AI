import { expect, test } from "@playwright/test";
import { expectScreenReady, menuPaths, withFreshPage } from "../helpers";
import { ADMIN_EMAIL, MISSING_CREDENTIALS, SKIP_REASON, realSignIn } from "./helpers";

const TEACHER_EMAIL = process.env["NEXUS_E2E_TEACHER_EMAIL"] ?? "";
const LEARNER_EMAIL = process.env["NEXUS_E2E_LEARNER_EMAIL"] ?? "";
const PERSONAS = [
  { role: "admin", email: ADMIN_EMAIL },
  { role: "teacher", email: TEACHER_EMAIL },
  { role: "learner", email: LEARNER_EMAIL },
] as const;
const FAILED_TEXT =
  /could(?: not|n't) (?:load|be loaded)|failed to load|unable to load|something went wrong|no access|access denied/i;

async function stage4Paths(): Promise<Set<string>> {
  // The scripts typecheck has JSX disabled. Load the registry at runtime and leave its page loaders idle.
  const registryPath = "../../apps/campus/src/app/modules.ts";
  const { MODULES } = (await import(registryPath)) as {
    MODULES: readonly { moduleId: string; path: string }[];
  };
  return new Set(
    MODULES.filter(({ moduleId }) => /^M(29|3[0-6])$/.test(moduleId)).map(({ path }) => `/${path}`),
  );
}

test.skip(MISSING_CREDENTIALS, SKIP_REASON);
test.skip(
  !TEACHER_EMAIL || !LEARNER_EMAIL,
  "Set NEXUS_E2E_TEACHER_EMAIL and NEXUS_E2E_LEARNER_EMAIL for the admin's Stage 4 demo tenant",
);

for (const { role, email } of PERSONAS) {
  test(`@real stage 4: ${role} M29–M36 screens on real data`, async ({ browser, baseURL }) => {
    test.setTimeout(10 * 60_000);
    const stagePaths = await stage4Paths();
    await withFreshPage(browser, { baseURL: baseURL ?? "" }, async (page) => {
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
      const paths = (await menuPaths(page)).filter((path) => stagePaths.has(path));
      expect(paths.length, `No M29–M36 menu screens for ${role}`).toBeGreaterThan(0);
      for (const path of paths) {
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
    });
  });
}
