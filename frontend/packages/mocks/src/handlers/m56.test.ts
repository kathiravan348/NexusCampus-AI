import {
  AccessTapSchema,
  ApiErrorSchema,
  CampusCardSchema,
  SpendingLimitSchema,
  TopUpSchema,
  WalletEntrySchema,
  WalletSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER, roleId } from "../fixtures";
import {
  ACCESS_TAP,
  CAMPUS_CARD,
  TOP_UP,
  WALLET,
  WALLET_ENTRY,
} from "../fixtures/ids-stage6-wallet";
import { server } from "../node";
import type { Parser } from "./route";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax, harmony: hm } = TENANT;
const ADMINS = [
  [ls, USER.lsPriya],
  [rv, USER.rvHelen],
  [nb, USER.nbRobert],
  [ax, USER.axKarthik],
  [hm, USER.hmWeiLing],
] as const;

const CardPage = pageSchema(CampusCardSchema);
const WalletPage = pageSchema(WalletSchema);
const EntryPage = pageSchema(WalletEntrySchema);
const TopUpPage = pageSchema(TopUpSchema);
const TapPage = pageSchema(AccessTapSchema);

function walletPaths(id: string) {
  const detail = `/wallets/${id}`;
  return {
    detail,
    entries: `${detail}/entries`,
    topUps: `${detail}/top-ups`,
    limit: `${detail}/spending-limit`,
  };
}

const RV = walletPaths(WALLET.rvOliver);
const LS = walletPaths(WALLET.lsKavya);
const paths = ["/campus-cards", "/wallets", ...Object.values(RV), "/access-taps"];

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function enableWallets(tenantId: string) {
  if (!mockDb.entitlements.some((row) => row.tenantId === tenantId && row.moduleId === "M56")) {
    mockDb.entitlements.push({
      tenantId,
      moduleId: "M56",
      enabled: true,
      source: "plan",
      expiresAt: null,
    });
  }
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status, response.url).toBe(200);
  return schema.parse(await response.json());
}

const ERROR_MESSAGES = {
  forbidden: "You do not have permission for this.",
  invalid_request: "The request is not valid.",
  module_disabled: "This module is not part of the institution's plan.",
  not_found: "Not found.",
} as const;

async function expectError(response: Response, status: number, code: keyof typeof ERROR_MESSAGES) {
  expect(response.status, response.url).toBe(status);
  const { error } = ApiErrorSchema.parse(await response.json());
  expect(error).toEqual({
    code,
    message: ERROR_MESSAGES[code],
    ...(status === 400
      ? { details: [{ path: expect.any(String), message: "Invalid filter value" }] }
      : {}),
  });
}

const ids = (page: { items: readonly { id: string }[] }) => page.items.map((row) => row.id);
const newestFirst = (times: string[]) => [...times].sort((a, b) => Date.parse(b) - Date.parse(a));

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M56 read handlers", () => {
  it.each(ADMINS)("serves every endpoint to the admin of %s", async (tenantId, userId) => {
    enableWallets(tenantId);
    const read = (path: string) => get(path, userId, tenantId);
    const cards = await parse(await read("/campus-cards"), CardPage);
    const wallets = await parse(await read("/wallets"), WalletPage);
    const taps = await parse(await read("/access-taps"), TapPage);
    expect(cards.items).toEqual(mockDb.campusCards.filter((row) => row.tenantId === tenantId));
    expect(wallets.items).toEqual(mockDb.wallets.filter((row) => row.tenantId === tenantId));
    const tenantTaps = mockDb.accessTaps.filter((row) => row.tenantId === tenantId);
    expect(ids(taps).sort()).toEqual(tenantTaps.map((row) => row.id).sort());
    const tapTimes = taps.items.map((row) => row.at);
    expect(tapTimes).toEqual(newestFirst(tapTimes));
    expect(wallets.items.length).toBeGreaterThan(0);

    for (const wallet of wallets.items) {
      const path = walletPaths(wallet.id);
      expect(await parse(await read(path.detail), WalletSchema)).toEqual(wallet);
      const entries = await parse(await read(path.entries), EntryPage);
      const topUps = await parse(await read(path.topUps), TopUpPage);
      expect(ids(entries).sort()).toEqual(
        mockDb.walletEntries
          .filter((row) => row.walletId === wallet.id)
          .map((row) => row.id)
          .sort(),
      );
      const entryTimes = entries.items.map((row) => row.at);
      expect(entryTimes).toEqual(newestFirst(entryTimes));
      expect(entries.items[0]?.balanceAfter).toBe(wallet.balance);
      expect(topUps.items).toEqual(mockDb.topUps.filter((row) => row.walletId === wallet.id));
      const limit = mockDb.spendingLimits.find((row) => row.walletId === wallet.id);
      const response = await read(path.limit);
      if (limit) expect(await parse(response, SpendingLimitSchema)).toEqual(limit);
      else await expectError(response, 404, "not_found");
    }
  });

  it("narrows each list with its filters", async () => {
    enableWallets(ls);
    const readLS = (path: string) => get(path, USER.lsPriya, ls);
    const staffCards = await parse(await get("/campus-cards?holderKind=staff"), CardPage);
    expect(ids(staffCards)).toEqual([CAMPUS_CARD.rvTom, CAMPUS_CARD.rvHelen]);
    const lost = await parse(
      await readLS("/campus-cards?holderKind=learner&status=lost"),
      CardPage,
    );
    expect(ids(lost)).toEqual([CAMPUS_CARD.lsRohan]);
    const staffWallets = await parse(await get("/wallets?holderKind=staff"), WalletPage);
    expect(ids(staffWallets)).toEqual([WALLET.rvTom, WALLET.rvHelen]);
    const closed = await parse(await get("/wallets?holderKind=learner&status=closed"), WalletPage);
    expect(ids(closed)).toEqual([WALLET.rvMia]);
    const purchases = await parse(await get(`${RV.entries}?kind=purchase`), EntryPage);
    expect(ids(purchases)).toEqual([WALLET_ENTRY.rvStore, WALLET_ENTRY.rvCanteen]);

    const tap = await parse(await readLS(`/access-taps?cardId=${CAMPUS_CARD.lsRohan}`), TapPage);
    expect(ids(tap)).toEqual([ACCESS_TAP.lsRohanLost]);
    const granted = await parse(await readLS("/access-taps?result=granted"), TapPage);
    expect(ids(granted)).toEqual([ACCESS_TAP.lsKavyaGranted]);

    const [posted] = mockDb.topUps;
    if (!posted) throw new Error("Expected a demo top-up");
    const pending = {
      ...posted,
      id: "tu-ls-kavya-pending-test",
      status: "pending" as const,
      walletEntryId: null,
      createdAt: "2026-12-10T08:00:00Z",
      updatedAt: "2026-12-10T08:00:00Z",
    };
    mockDb.topUps.push(pending);
    expect(ids(await parse(await readLS(LS.topUps), TopUpPage))).toEqual([
      pending.id,
      TOP_UP.lsKavya,
    ]);
    const succeeded = await parse(await readLS(`${LS.topUps}?status=succeeded`), TopUpPage);
    expect(ids(succeeded)).toEqual([TOP_UP.lsKavya]);
  });

  it("scopes a guardian with a staff profile to their own records and linked child", async () => {
    enableWallets(ls);
    const topUp = mockDb.topUps.find((row) => row.id === TOP_UP.lsKavya);
    const guardian = mockDb.users.find(
      (row) => row.tenantId === ls && row.personId === topUp?.payerPersonId,
    );
    if (!guardian) throw new Error("Expected a demo guardian for Kavya");
    const read = (path: string) => get(path, guardian.id, ls);
    const cards = await parse(await read("/campus-cards"), CardPage);
    const wallets = await parse(await read("/wallets"), WalletPage);
    expect(ids(cards)).toEqual([CAMPUS_CARD.lsKavya, CAMPUS_CARD.lsArjun]);
    expect(ids(wallets)).toEqual([WALLET.lsKavya, WALLET.lsArjun]);
    expect((await parse(await read(LS.detail), WalletSchema)).id).toBe(WALLET.lsKavya);
    const entries = await parse(await read(LS.entries), EntryPage);
    expect(ids(entries)).toEqual([
      WALLET_ENTRY.lsStoreReversal,
      WALLET_ENTRY.lsStore,
      WALLET_ENTRY.lsCanteen,
      WALLET_ENTRY.lsKavyaCredit,
    ]);
    expect(ids(await parse(await read(LS.topUps), TopUpPage))).toEqual([TOP_UP.lsKavya]);
    expect((await parse(await read(LS.limit), SpendingLimitSchema)).walletId).toBe(WALLET.lsKavya);
    for (const path of Object.values(walletPaths(WALLET.lsRohan))) {
      await expectError(await read(path), 404, "not_found");
    }
  });

  it("limits guardian-only reads to linked learners", async () => {
    const read = (path: string) => get(path, USER.rvGrace);
    expect(ids(await parse(await read("/campus-cards"), CardPage))).toEqual([
      CAMPUS_CARD.rvOliver,
      CAMPUS_CARD.rvMia,
    ]);
    expect(ids(await parse(await read("/wallets"), WalletPage))).toEqual([
      WALLET.rvOliver,
      WALLET.rvMia,
    ]);
    expect((await parse(await read(RV.detail), WalletSchema)).id).toBe(WALLET.rvOliver);
    expect(ids(await parse(await read(RV.entries), EntryPage))).toEqual([
      WALLET_ENTRY.rvStore,
      WALLET_ENTRY.rvCanteen,
      WALLET_ENTRY.rvOliverCredit,
    ]);
    const mia = walletPaths(WALLET.rvMia);
    expect(ids(await parse(await read(mia.topUps), TopUpPage))).toEqual([TOP_UP.rvMia]);
    expect((await parse(await read(RV.limit), SpendingLimitSchema)).walletId).toBe(WALLET.rvOliver);
    for (const path of Object.values(walletPaths(WALLET.rvHelen))) {
      await expectError(await read(path), 404, "not_found");
    }
  });

  it("limits learners to their own wallet and denies family access to taps", async () => {
    const wallets = await parse(await get("/wallets", USER.rvOliver), WalletPage);
    expect(ids(wallets)).toEqual([WALLET.rvOliver]);
    await expectError(await get(`/wallets/${WALLET.rvMia}`, USER.rvOliver), 404, "not_found");
    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      await expectError(await get("/access-taps", userId), 403, "forbidden");
    }
  });

  it("limits a staff member with wallet read to their own staff profile", async () => {
    const teacher = mockDb.roles.find((row) => row.id === roleId(rv, "teacher"));
    if (!teacher) throw new Error("Expected a demo teacher role");
    teacher.permissions.push("m56.wallet.read");
    expect(ids(await parse(await get("/campus-cards", USER.rvTom), CardPage))).toEqual([
      CAMPUS_CARD.rvTom,
    ]);
    expect(ids(await parse(await get("/wallets", USER.rvTom), WalletPage))).toEqual([WALLET.rvTom]);
    await expectError(await get(RV.detail, USER.rvTom), 404, "not_found");
    await expectError(await get("/access-taps", USER.rvTom), 403, "forbidden");
  });

  it("denies a teacher without an M56 grant on every endpoint", async () => {
    for (const path of paths) await expectError(await get(path, USER.rvTom), 403, "forbidden");
  });

  it("hides foreign wallet and card ids and rejects malformed filters", async () => {
    for (const path of [...Object.values(LS), `/access-taps?cardId=${CAMPUS_CARD.lsKavya}`]) {
      await expectError(await get(path), 404, "not_found");
    }
    for (const path of [
      "/campus-cards?holderKind=visitor",
      "/campus-cards?status=frozen",
      "/wallets?holderKind=visitor",
      "/wallets?status=lost",
      `${RV.entries}?kind=unknown`,
      `${RV.topUps}?status=active`,
      "/access-taps?cardId=",
      "/access-taps?result=active",
    ]) {
      await expectError(await get(path), 400, "invalid_request");
    }
  });

  it("checks the module entitlement on every endpoint", async () => {
    await expectError(await get("/wallets", USER.lsPriya, ls), 403, "module_disabled");
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M56"),
    );
    for (const path of paths) await expectError(await get(path), 403, "module_disabled");
  });
});
