/**
 * Exports the demo tenancy fixtures as JSON for the backend seed (NEX-043):
 * `pnpm --filter @nexus/mocks export:fixtures` → `backend/src/nexus/seed/demo_fixtures.json`.
 * The mocks stay the single source of truth; `fixtures/export.test.ts` fails when the JSON is stale.
 * Fixtures are TypeScript with extension-less imports, so they are loaded through Vite (a root dev dependency).
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
export const EXPORT_PATH = path.resolve(
  here,
  "../../../../backend/src/nexus/seed/demo_fixtures.json",
);
/** Rights of the built-in roles for real institutions (NEX-784). */
export const ROLES_PATH = path.resolve(
  here,
  "../../../../backend/src/nexus/provisioning/system_roles.json",
);
/** Theme tokens + contrast results for the backend guard (NEX-053). */
export const TOKENS_PATH = path.resolve(
  here,
  "../../../../backend/src/nexus/modules/m03/design_tokens.json",
);

/** Known message keys and formatjs ICU verdicts for the backend texts API (NEX-054). */
export const KEYS_PATH = path.resolve(
  here,
  "../../../../backend/src/nexus/modules/m04/message_keys.json",
);
/** Column headings of report files (NEX-688). */
/** Texts of the public websites (NEX-697). */
export const SITE_TEXTS_PATH = path.resolve(
  here,
  "../../../../backend/src/nexus/modules/m78/site_texts.json",
);
export const LABELS_PATH = path.resolve(
  here,
  "../../../../backend/src/nexus/modules/m74/labels.json",
);
export const ICU_CASES_PATH = path.resolve(here, "../../../../backend/tests/m04/icu_cases.json");

/** Staff and role permissions for the control backend seed (NEX-096). */
export const CONTROL_PATH = path.resolve(
  here,
  "../../../../backend/src/nexus/control/control_fixtures.json",
);

/** Contract parity samples with Zod's verdicts for the backend models (NEX-059). */
export const PARITY_PATH = path.resolve(here, "../../../../backend/tests/parity/samples.json");
/** Control contract parity samples with Zod's verdicts (NEX-116). */
export const CONTROL_PARITY_PATH = path.resolve(
  here,
  "../../../../backend/tests/parity/control_samples.json",
);
export const MOCK_ROUTES_PATH = path.resolve(
  here,
  "../../../../backend/tests/parity/mock_routes.json",
);

const server = await createServer({
  root: path.resolve(here, ".."),
  logLevel: "error",
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true, include: [] },
});
try {
  const mod = (await server.ssrLoadModule("/src/fixtures/export.ts")) as {
    demoFixturesJson: () => string;
    systemRolesJson: () => string;
  };
  writeFileSync(EXPORT_PATH, mod.demoFixturesJson(), "utf8");
  writeFileSync(ROLES_PATH, mod.systemRolesJson(), "utf8");
  console.log(`wrote ${path.relative(process.cwd(), EXPORT_PATH)} and the built-in roles`);
  const tokens = (await server.ssrLoadModule("/src/fixtures/design-tokens.ts")) as {
    designTokensJson: () => string;
  };
  writeFileSync(TOKENS_PATH, tokens.designTokensJson(), "utf8");
  console.log(`wrote ${path.relative(process.cwd(), TOKENS_PATH)}`);
  const catalogue = (await server.ssrLoadModule("/src/fixtures/catalogue.ts")) as {
    messageKeysJson: () => string;
    icuCasesJson: () => string;
    reportLabelsJson: () => string;
    siteTextsJson: () => string;
  };
  writeFileSync(KEYS_PATH, catalogue.messageKeysJson(), "utf8");
  writeFileSync(ICU_CASES_PATH, catalogue.icuCasesJson(), "utf8");
  writeFileSync(LABELS_PATH, catalogue.reportLabelsJson(), "utf8");
  writeFileSync(SITE_TEXTS_PATH, catalogue.siteTextsJson(), "utf8");
  console.log(`wrote ${path.relative(process.cwd(), KEYS_PATH)} and the ICU cases`);
  const parity = (await server.ssrLoadModule("/src/fixtures/parity.ts")) as {
    paritySamplesJson: () => string;
  };
  writeFileSync(PARITY_PATH, parity.paritySamplesJson(), "utf8");
  console.log(`wrote ${path.relative(process.cwd(), PARITY_PATH)}`);
  const control = (await server.ssrLoadModule("/src/control/export.ts")) as {
    controlFixturesJson: () => string;
  };
  writeFileSync(CONTROL_PATH, control.controlFixturesJson(), "utf8");
  console.log(`wrote ${path.relative(process.cwd(), CONTROL_PATH)}`);
  const controlParity = (await server.ssrLoadModule("/src/control/parity.ts")) as {
    controlParitySamplesJson: () => string;
  };
  writeFileSync(CONTROL_PARITY_PATH, controlParity.controlParitySamplesJson(), "utf8");
  console.log(`wrote ${path.relative(process.cwd(), CONTROL_PARITY_PATH)}`);
  const routes = (await server.ssrLoadModule("/src/fixtures/routes.ts")) as {
    mockRoutesJson: () => string;
  };
  writeFileSync(MOCK_ROUTES_PATH, routes.mockRoutesJson(), "utf8");
  console.log(`wrote ${path.relative(process.cwd(), MOCK_ROUTES_PATH)}`);
} finally {
  await server.close();
}
