import { FRANCHISE_AGREEMENT, ROYALTY_STATEMENT, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  useCatalogueAdoptions,
  useComparisonSuggestions,
  useFranchiseAgreements,
  useGroupCatalogueItems,
  useGroupKpis,
  useGroupSettings,
  useRoyaltyStatements,
  useSettingOverrides,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M73 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      kpis: useGroupKpis({ code: "enrolment" }),
      comparisons: useComparisonSuggestions({ decision: "pending" }),
      items: useGroupCatalogueItems({ kind: "fee_heads" }),
      adoptions: useCatalogueAdoptions(),
      settings: useGroupSettings(),
      overrides: useSettingOverrides(),
      agreements: useFranchiseAgreements(),
      statements: useRoyaltyStatements({
        agreementId: FRANCHISE_AGREEMENT.percent,
        status: "paid",
      }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.kpis.data?.total).toBe(4);
      expect(r.comparisons.data?.total).toBe(0);
      expect(r.items.data?.total).toBe(1);
      expect(r.adoptions.data?.total).toBe(2);
      expect(r.settings.data?.total).toBe(3);
      expect(r.overrides.data?.total).toBe(1);
      expect(r.agreements.data?.total).toBe(2);
      expect(r.statements.data?.items.map((row) => row.id)).toEqual([ROYALTY_STATEMENT.paid]);
    },
    { timeout: 5000 },
  );
});
