import { TENANT, USER, resetMockDb } from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useAccessTaps,
  useCampusCards,
  useSpendingLimit,
  useTopUps,
  useWallet,
  useWalletEntries,
  useWallets,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M56 hooks", () => {
  it("loads cards, wallets, entries, top-ups, limits and taps", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const walletId = "wl-rv-oliver";
    const { result } = renderHook(
      () => ({
        cards: useCampusCards({ holderKind: "learner", status: "blocked" }),
        wallets: useWallets({ holderKind: "learner", status: "active" }),
        wallet: useWallet(walletId),
        entries: useWalletEntries(walletId, { kind: "purchase" }),
        topUps: useTopUps("wl-rv-mia", { status: "refunded" }),
        limit: useSpendingLimit(walletId),
        taps: useAccessTaps({ cardId: "cc-rv-oliver", result: "denied" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.cards.data?.items.map((row) => row.id)).toEqual(["cc-rv-mia"]);
        expect(hooks.wallets.data?.items.map((row) => row.id)).toEqual([walletId]);
        expect(hooks.wallet.data?.id).toBe(walletId);
        expect(hooks.entries.data?.items.map((row) => row.id)).toEqual([
          "we-rv-store",
          "we-rv-canteen",
        ]);
        expect(hooks.topUps.data?.items.map((row) => row.id)).toEqual(["tu-rv-mia"]);
        expect(hooks.limit.data?.walletId).toBe(walletId);
        expect(hooks.taps.data?.items.map((row) => row.id)).toEqual(["at-rv-oliver-late"]);
      },
      { timeout: 5000 },
    );
  });

  it.each([null, ""])("keeps wallet-specific hooks idle without an id (%s)", async (walletId) => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        restoring: useIsRestoring(),
        queries: [
          useWallet(walletId),
          useWalletEntries(walletId),
          useTopUps(walletId),
          useSpendingLimit(walletId),
        ],
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
    for (const query of result.current.queries) {
      expect(query.fetchStatus).toBe("idle");
      expect(query.status).toBe("pending");
    }
  });
});
