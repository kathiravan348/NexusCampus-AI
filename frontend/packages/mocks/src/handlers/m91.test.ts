import {
  ConsentSchema,
  FileLinkSchema,
  LearnerMediaConsentSchema,
  MediaItemSchema,
  MediaUploadSchema,
  PortfolioEntrySchema,
  PortfolioExportSchema,
  PortfolioSchema,
  pageSchema,
  type MediaUploadRequest,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  LEARNER,
  MEDIA_ITEM,
  MEDIA_SHARING_CONSENTS,
  PERSON,
  PORTFOLIO,
  PORTFOLIO_ENTRY,
  TENANT,
  USER,
} from "../fixtures";
import { mockRoutes } from "../fixtures/routes";
import { roleId, type SystemRoleKey } from "../fixtures/ids";
import { server } from "../node";
import type { Parser } from "./route";

const ls = TENANT.littleSteps;

function get(path: string, userId: string = USER.lsPriya, tenantId: string = ls) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

function putConsent(
  learnerId: string,
  body: unknown,
  options: { key?: string; userId?: string; tenantId?: string } = {},
) {
  const { key, userId = USER.lsPriya, tenantId = ls } = options;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    [MOCK_HEADER.tenant]: tenantId,
    [MOCK_HEADER.user]: userId,
  };
  if (key !== undefined) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1/learners/${learnerId}/media-consent`, {
    method: "PUT",
    headers,
    body: JSON.stringify(body),
  });
}

function signInAs(tenantId: string, userId: string, personId: string, role: SystemRoleKey) {
  const user = mockDb.users.find((row) => row.id === userId)!;
  user.personId = personId;
  const assignment = mockDb.roleAssignments.find((row) => row.userId === user.id)!;
  mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user.id);
  mockDb.roleAssignments.push({ ...assignment, roleId: roleId(tenantId, role) });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M91 read handlers", () => {
  it("merges media-sharing consents and serves all M91 endpoints to an admin", async () => {
    for (const consent of MEDIA_SHARING_CONSENTS) {
      expect(mockDb.consents.some((row) => row.id === consent.id)).toBe(true);
    }

    const lsMedia = mockDb.mediaItems.filter((row) => row.tenantId === ls);
    const deletedMedia = { ...lsMedia[0]!, id: "mdi-ls-deleted", status: "deleted" as const };
    mockDb.mediaItems.push(deletedMedia);

    const media = await parse(await get("/media-items"), pageSchema(MediaItemSchema));
    expect(media.items).toEqual(lsMedia);
    expect(media.items.some((row) => row.id === deletedMedia.id)).toBe(false);

    const consents = await parse(
      await get("/learner-media-consents"),
      pageSchema(LearnerMediaConsentSchema),
    );
    expect(consents.items).toEqual(
      mockDb.learnerMediaConsents.filter((row) => row.tenantId === ls),
    );
    const byLearner = await parse(
      await get(`/learner-media-consents?learnerId=${LEARNER.lsIshaan}`),
      pageSchema(LearnerMediaConsentSchema),
    );
    expect(byLearner.items).toEqual(
      mockDb.learnerMediaConsents.filter(
        (row) => row.tenantId === ls && row.learnerId === LEARNER.lsIshaan,
      ),
    );

    const portfolios = await parse(await get("/portfolios"), pageSchema(PortfolioSchema));
    expect(portfolios.items).toEqual(mockDb.portfolios.filter((row) => row.tenantId === ls));

    const portfolio = await parse(await get(`/portfolios/${PORTFOLIO.lsIshaan}`), PortfolioSchema);
    expect(portfolio.id).toBe(PORTFOLIO.lsIshaan);

    const entries = await parse(
      await get(`/portfolios/${PORTFOLIO.lsIshaan}/entries`),
      pageSchema(PortfolioEntrySchema),
    );
    expect(entries.items).toEqual(
      mockDb.portfolioEntries.filter((row) => row.portfolioId === PORTFOLIO.lsIshaan),
    );

    const exportsPage = await parse(
      await get(`/portfolios/${PORTFOLIO.lsIshaan}/exports`),
      pageSchema(PortfolioExportSchema),
    );
    expect(exportsPage.items).toEqual(
      mockDb.portfolioExports.filter((row) => row.portfolioId === PORTFOLIO.lsIshaan),
    );
  });

  it("hides staff-only portfolios, uncleared media and withdrawn consent", async () => {
    const ishaan = mockDb.learners.find((row) => row.id === LEARNER.lsIshaan)!;
    const rel = mockDb.guardianRelationships.find(
      (row) => row.tenantId === ls && row.learnerPersonId === ishaan.personId,
    )!;
    const basePortfolio = mockDb.portfolios.find((row) => row.id === PORTFOLIO.lsIshaan)!;
    const staffOnly = {
      ...basePortfolio,
      id: "pfl-ls-staff-only",
      visibility: "staff_only" as const,
    };
    const kavyaPortfolio = {
      ...basePortfolio,
      id: "pfl-ls-kavya",
      learnerId: LEARNER.lsKavya,
    };
    mockDb.portfolios.push(staffOnly, kavyaPortfolio);

    const baseEntry = mockDb.portfolioEntries.find((row) => row.id === PORTFOLIO_ENTRY.media)!;
    const blockedEntry = {
      ...baseEntry,
      id: "pfe-ls-blocked-media",
      refId: MEDIA_ITEM.lsGroup,
    };
    mockDb.portfolioEntries.push(blockedEntry);

    signInAs(ls, USER.lsPriya, rel.guardianPersonId, "guardian");

    const media = await get("/media-items");
    expect(media.status).toBe(403);
    expect(await media.json()).toMatchObject({ error: { code: "forbidden" } });
    // D93: a guardian reads only the media-sharing answers of their responsible children.
    const ownConsents = await parse(
      await get("/learner-media-consents"),
      pageSchema(LearnerMediaConsentSchema),
    );
    expect(ownConsents.items.map((row) => row.learnerId)).toContain(LEARNER.lsIshaan);
    expect(ownConsents.items.some((row) => row.learnerId === LEARNER.lsKavya)).toBe(false);

    const portfolios = await parse(await get("/portfolios"), pageSchema(PortfolioSchema));
    expect(portfolios.items.map((row) => row.id)).toEqual([PORTFOLIO.lsIshaan]);
    expect((await get(`/portfolios?learnerId=${LEARNER.lsKavya}`)).status).toBe(404);
    expect((await get(`/portfolios/${staffOnly.id}`)).status).toBe(404);
    expect((await get(`/portfolios/${staffOnly.id}/entries`)).status).toBe(404);
    expect((await get(`/portfolios/${staffOnly.id}/exports`)).status).toBe(404);
    expect((await get(`/portfolios/${kavyaPortfolio.id}`)).status).toBe(404);

    const entries = await parse(
      await get(`/portfolios/${PORTFOLIO.lsIshaan}/entries`),
      pageSchema(PortfolioEntrySchema),
    );
    expect(entries.items.map((row) => row.id)).toEqual([
      PORTFOLIO_ENTRY.media,
      PORTFOLIO_ENTRY.observation,
    ]);
    expect(entries.items.some((row) => row.id === blockedEntry.id)).toBe(false);

    // Withdrawing media consent hides the previously cleared media entry at once.
    const ishaanMediaConsent = mockDb.learnerMediaConsents.find(
      (row) => row.tenantId === ls && row.learnerId === LEARNER.lsIshaan,
    )!;
    const sourceConsent = mockDb.consents.find((row) => row.id === ishaanMediaConsent.consentId)!;
    sourceConsent.status = "withdrawn";

    const afterWithdrawal = await parse(
      await get(`/portfolios/${PORTFOLIO.lsIshaan}/entries`),
      pageSchema(PortfolioEntrySchema),
    );
    expect(afterWithdrawal.items.map((row) => row.id)).toEqual([PORTFOLIO_ENTRY.observation]);
  });

  it("denies learners on media endpoints and limits them to own shared portfolios", async () => {
    const basePortfolio = mockDb.portfolios.find((row) => row.id === PORTFOLIO.lsIshaan)!;
    const staffOnly = {
      ...basePortfolio,
      id: "pfl-ls-staff-only",
      visibility: "staff_only" as const,
    };
    const kavyaPortfolio = {
      ...basePortfolio,
      id: "pfl-ls-kavya",
      learnerId: LEARNER.lsKavya,
    };
    mockDb.portfolios.push(staffOnly, kavyaPortfolio);

    signInAs(ls, USER.lsPriya, PERSON.lsIshaan, "learner");

    const media = await get("/media-items");
    expect(media.status).toBe(403);
    expect(await media.json()).toMatchObject({ error: { code: "forbidden" } });
    const consents = await parse(
      await get("/learner-media-consents"),
      pageSchema(LearnerMediaConsentSchema),
    );
    expect(consents.items).toEqual([]);

    const portfolios = await parse(await get("/portfolios"), pageSchema(PortfolioSchema));
    expect(portfolios.items.map((row) => row.id)).toEqual([PORTFOLIO.lsIshaan]);
    expect((await get(`/portfolios/${staffOnly.id}`)).status).toBe(404);
    expect((await get(`/portfolios/${kavyaPortfolio.id}`)).status).toBe(404);
    expect((await get(`/portfolios?learnerId=${LEARNER.lsKavya}`)).status).toBe(404);

    const entries = await parse(
      await get(`/portfolios/${PORTFOLIO.lsIshaan}/entries`),
      pageSchema(PortfolioEntrySchema),
    );
    expect(entries.items.map((row) => row.id)).toEqual([
      PORTFOLIO_ENTRY.media,
      PORTFOLIO_ENTRY.observation,
    ]);
  });

  it("returns 404 for another tenant's learner and portfolio IDs", async () => {
    for (const route of [
      `/learner-media-consents?learnerId=${LEARNER.rvMia}`,
      `/portfolios?learnerId=${LEARNER.rvMia}`,
      `/portfolios/${PORTFOLIO.rvMia}`,
      `/portfolios/${PORTFOLIO.rvMia}/entries`,
      `/portfolios/${PORTFOLIO.rvMia}/exports`,
    ]) {
      expect((await get(route)).status).toBe(404);
    }
  });

  it("requires M91 permissions and module entitlement", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.lsPriya);
    const forbidden = await get("/portfolios");
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== ls || row.moduleId !== "M91",
    );
    const disabled = await get("/portfolios");
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});

describe("M91 guardian media consent write", () => {
  it("updates linked consent, replays keys, creates rows and toggles media", async () => {
    const ishaan = mockDb.learners.find((row) => row.id === LEARNER.lsIshaan)!;
    const rel = mockDb.guardianRelationships.find(
      (row) => row.tenantId === ls && row.learnerPersonId === ishaan.personId,
    )!;
    signInAs(ls, USER.lsPriya, rel.guardianPersonId, "guardian");

    const entryIds = async () => {
      const page = await parse(
        await get(`/portfolios/${PORTFOLIO.lsIshaan}/entries`),
        pageSchema(PortfolioEntrySchema),
      );
      return page.items.map((row) => row.id);
    };
    expect(await entryIds()).toEqual([PORTFOLIO_ENTRY.media, PORTFOLIO_ENTRY.observation]);

    const optedOut = await parse(
      await putConsent(LEARNER.lsIshaan, { status: "opted_out" }, { key: "key-opt-out" }),
      LearnerMediaConsentSchema,
    );
    expect(optedOut.status).toBe("opted_out");
    expect(optedOut.consentId).not.toBeNull();
    const withdrawn = ConsentSchema.parse(
      mockDb.consents.find((row) => row.id === optedOut.consentId),
    );
    expect(withdrawn.status).toBe("withdrawn");
    expect(withdrawn.withdrawnAt).not.toBeNull();
    expect(withdrawn.givenByPersonId).toBe(rel.guardianPersonId);
    expect(withdrawn.method).toBe("in_app");
    expect(await entryIds()).toEqual([PORTFOLIO_ENTRY.observation]);

    const allowed = await parse(
      await putConsent(LEARNER.lsIshaan, { status: "allowed" }, { key: "key-allow" }),
      LearnerMediaConsentSchema,
    );
    expect(allowed.status).toBe("allowed");
    expect(allowed.consentId).toBe(optedOut.consentId);
    const granted = ConsentSchema.parse(
      mockDb.consents.find((row) => row.id === allowed.consentId),
    );
    expect(granted.status).toBe("granted");
    expect(granted.withdrawnAt).toBeNull();
    expect(granted.recordedAt).not.toBe(withdrawn.recordedAt);
    expect(granted.givenByPersonId).toBe(rel.guardianPersonId);
    expect(granted.method).toBe("in_app");
    expect(await entryIds()).toEqual([PORTFOLIO_ENTRY.media, PORTFOLIO_ENTRY.observation]);

    // Deny by default without a consent row; creating from scratch and replaying stores one row.
    mockDb.learnerMediaConsents = mockDb.learnerMediaConsents.filter(
      (row) => row.tenantId !== ls || row.learnerId !== LEARNER.lsIshaan,
    );
    mockDb.consents = mockDb.consents.filter(
      (row) =>
        row.tenantId !== ls || row.personId !== ishaan.personId || row.purpose !== "media_sharing",
    );
    expect(await entryIds()).toEqual([PORTFOLIO_ENTRY.observation]);

    const created = await parse(
      await putConsent(LEARNER.lsIshaan, { status: "allowed" }, { key: "key-create" }),
      LearnerMediaConsentSchema,
    );
    const replayed = await parse(
      await putConsent(LEARNER.lsIshaan, { status: "opted_out" }, { key: "key-create" }),
      LearnerMediaConsentSchema,
    );
    expect(replayed).toEqual(created);
    const mediaConsents = mockDb.consents.filter(
      (row) =>
        row.tenantId === ls && row.personId === ishaan.personId && row.purpose === "media_sharing",
    );
    expect(mediaConsents).toHaveLength(1);
    expect(ConsentSchema.parse(mediaConsents[0]).status).toBe("granted");
    expect(await entryIds()).toEqual([PORTFOLIO_ENTRY.media, PORTFOLIO_ENTRY.observation]);
  });

  it("enforces deny order, relationship checks, idempotency key and 422 body", async () => {
    const ishaan = mockDb.learners.find((row) => row.id === LEARNER.lsIshaan)!;
    const rel = mockDb.guardianRelationships.find(
      (row) => row.tenantId === ls && row.learnerPersonId === ishaan.personId,
    )!;
    const kavya = mockDb.learners.find((row) => row.id === LEARNER.lsKavya)!;
    const kavyaRel = mockDb.guardianRelationships.find(
      (row) => row.tenantId === ls && row.learnerPersonId === kavya.personId,
    )!;
    const putStatus = async (...args: Parameters<typeof putConsent>) =>
      (await putConsent(...args)).status;

    // Staff (not guardian) -> 404 even without an idempotency key.
    expect(await putStatus(LEARNER.lsIshaan, { status: "opted_out" })).toBe(404);

    // Learner -> 404.
    signInAs(ls, USER.lsPriya, PERSON.lsIshaan, "learner");
    expect(await putStatus(LEARNER.lsIshaan, { status: "opted_out" }, { key: "k1" })).toBe(404);

    // Other guardian -> 404.
    signInAs(ls, USER.lsPriya, kavyaRel.guardianPersonId, "guardian");
    expect(await putStatus(LEARNER.lsIshaan, { status: "opted_out" }, { key: "k2" })).toBe(404);

    // Responsible guardian checks: other tenant, no parental responsibility, ended/future dates.
    signInAs(ls, USER.lsPriya, rel.guardianPersonId, "guardian");
    expect(await putStatus(LEARNER.rvMia, { status: "opted_out" }, { key: "k3" })).toBe(404);

    rel.parentalResponsibility = false;
    expect(await putStatus(LEARNER.lsIshaan, { status: "opted_out" }, { key: "k4" })).toBe(404);
    rel.parentalResponsibility = true;

    rel.effectiveTo = "2026-06-30";
    expect(await putStatus(LEARNER.lsIshaan, { status: "opted_out" }, { key: "k5" })).toBe(404);
    rel.effectiveTo = null;

    const originalFrom = rel.effectiveFrom;
    rel.effectiveFrom = "2099-01-01";
    expect(await putStatus(LEARNER.lsIshaan, { status: "opted_out" }, { key: "k6" })).toBe(404);
    rel.effectiveFrom = originalFrom;

    // Missing Idempotency-Key -> 400.
    const missingKey = await putConsent(LEARNER.lsIshaan, { status: "opted_out" });
    expect(missingKey.status).toBe(400);
    expect(await missingKey.json()).toMatchObject({ error: { code: "invalid_request" } });

    // Invalid body -> 422 with field path and fixed message only (never echoes body).
    const pending = await putConsent(LEARNER.lsIshaan, { status: "pending" }, { key: "k7" });
    expect(pending.status).toBe(422);
    const pendingText = await pending.text();
    expect(pendingText).not.toContain("pending");
    expect(JSON.parse(pendingText)).toMatchObject({
      error: {
        code: "invalid_request",
        details: [{ path: "status", message: "Invalid media consent field" }],
      },
    });

    const extra = await putConsent(
      LEARNER.lsIshaan,
      { status: "allowed", tenantId: ls },
      { key: "k8" },
    );
    expect(extra.status).toBe(422);
    expect(await extra.text()).not.toContain(ls);

    // No m91.portfolio.read -> 403 forbidden.
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.lsPriya);
    const forbidden = await putConsent(LEARNER.lsIshaan, { status: "opted_out" }, { key: "k9" });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });

    // M91 disabled -> 403 module_disabled (checked before permission).
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== ls || row.moduleId !== "M91",
    );
    const disabled = await putConsent(LEARNER.lsIshaan, { status: "opted_out" }, { key: "k10" });
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});

describe("M91 guardian media consent read (D93)", () => {
  const Page = pageSchema(LearnerMediaConsentSchema);
  const sunita = (path: string) => get(path, USER.lsSunita);
  const sunitaRelationships = () => {
    const personId = mockDb.users.find((row) => row.id === USER.lsSunita)!.personId;
    return mockDb.guardianRelationships.filter(
      (row) => row.tenantId === ls && row.guardianPersonId === personId,
    );
  };

  it("serves a guardian only their responsible children's rows", async () => {
    const page = await parse(await sunita("/learner-media-consents"), Page);
    expect(page.items.length).toBeGreaterThan(0);
    for (const row of page.items) {
      expect([LEARNER.lsIshaan, LEARNER.lsRohan]).toContain(row.learnerId);
    }
    const own = await parse(
      await sunita(`/learner-media-consents?learnerId=${LEARNER.lsIshaan}`),
      Page,
    );
    expect(own.items.map((row) => row.learnerId)).toEqual([LEARNER.lsIshaan]);
    expect((await sunita(`/learner-media-consents?learnerId=${LEARNER.lsKavya}`)).status).toBe(404);
  });

  it("serves nothing without parental responsibility or after the relationship ended", async () => {
    for (const row of sunitaRelationships()) row.parentalResponsibility = false;
    expect((await parse(await sunita("/learner-media-consents"), Page)).items).toEqual([]);
    resetMockDb();
    for (const row of sunitaRelationships()) row.effectiveTo = "2020-01-01";
    expect((await parse(await sunita("/learner-media-consents"), Page)).items).toEqual([]);
  });

  it("shows the guardian's new answer and refuses a viewer without either permission", async () => {
    const put = await putConsent(
      LEARNER.lsIshaan,
      { status: "opted_out" },
      {
        key: "d93-read-after-write",
        userId: USER.lsSunita,
      },
    );
    expect(put.status).toBe(200);
    const page = await parse(
      await sunita(`/learner-media-consents?learnerId=${LEARNER.lsIshaan}`),
      Page,
    );
    expect(page.items[0]).toMatchObject({ learnerId: LEARNER.lsIshaan, status: "opted_out" });

    for (const role of mockDb.roles.filter((row) => row.tenantId === ls)) {
      role.permissions = role.permissions.filter((code) => !code.startsWith("m91."));
    }
    const denied = await sunita("/learner-media-consents");
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ error: { code: "forbidden" } });
  });
});

describe("M91 media upload, complete and signed file handlers", () => {
  async function sha256(bytes: Uint8Array): Promise<string> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function postUpload(
    body: unknown,
    options: { key?: string; userId?: string; tenantId?: string } = {},
  ) {
    const { key, userId = USER.lsPriya, tenantId = ls } = options;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
    };
    if (key !== undefined) headers["Idempotency-Key"] = key;
    return fetch("http://localhost/api/v1/media-items/uploads", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  function postComplete(itemId: string, userId: string = USER.lsPriya, tenantId: string = ls) {
    return fetch(`http://localhost/api/v1/media-items/${itemId}/complete`, {
      method: "POST",
      headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
    });
  }

  async function postForm(
    url: string,
    fields: Record<string, string>,
    bytes: Uint8Array,
    type: string,
  ) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    form.append("file", new Blob([copy], { type }));
    return fetch(url, { method: "POST", body: form });
  }

  it("runs upload -> signed POST -> complete -> signed fetch and hides pending items", async () => {
    const payloadBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0xff, 0xd9]);
    const req: MediaUploadRequest = {
      kind: "photo",
      fileName: "blocks.jpg",
      contentType: "image/jpeg",
      sizeBytes: payloadBytes.byteLength,
      sha256: await sha256(payloadBytes),
      capturedAt: "2026-07-06T05:01:00Z",
      taggedLearnerIds: [LEARNER.lsIshaan],
      visibility: "tagged_families",
      caption: "Blocks on the mat.",
      outcomeIds: [],
    };

    const initRes = await postUpload(req, { key: "up-1" });
    expect(initRes.status).toBe(201);
    const initiated = MediaUploadSchema.parse(await initRes.json());
    expect(initiated.upload.url).toMatch(/^https:\/\/storage\.invalid\/uploads\//);

    // Same key + same body replays the exact same response; different body -> 409.
    const replayRes = await postUpload(req, { key: "up-1" });
    expect(replayRes.status).toBe(201);
    expect(await replayRes.json()).toEqual(initiated);
    const conflictRes = await postUpload({ ...req, fileName: "other.jpg" }, { key: "up-1" });
    expect(conflictRes.status).toBe(409);

    // Pending item is invisible to list and file fetch.
    const listBefore = await parse(await get("/media-items"), pageSchema(MediaItemSchema));
    expect(listBefore.items.some((row) => row.id === initiated.mediaItemId)).toBe(false);
    expect((await get(`/media-items/${initiated.mediaItemId}/file`)).status).toBe(404);

    // Complete before uploading bytes -> 422 at file, item remains pending.
    const missingFile = await postComplete(initiated.mediaItemId);
    expect(missingFile.status).toBe(422);
    expect(await missingFile.json()).toMatchObject({
      error: { details: [{ path: "file", message: "Invalid media upload field" }] },
    });

    // Wrong bytes -> 422 at file.
    const badPost = await postForm(
      initiated.upload.url,
      initiated.upload.fields,
      new Uint8Array([1, 2, 3]),
      "image/jpeg",
    );
    expect(badPost.status).toBe(204);
    expect((await postComplete(initiated.mediaItemId)).status).toBe(422);

    // Upload matching bytes and complete.
    const goodPost = await postForm(
      initiated.upload.url,
      initiated.upload.fields,
      payloadBytes,
      "image/jpeg",
    );
    expect(goodPost.status).toBe(204);
    const completed = await parse(await postComplete(initiated.mediaItemId), MediaItemSchema);
    expect(completed.id).toBe(initiated.mediaItemId);
    expect(completed.consentState).toBe("cleared");
    expect(completed.visibility).toBe("tagged_families");

    // Re-uploading different bytes to the old form never changes the promoted stored bytes (D128).
    await postForm(
      initiated.upload.url,
      initiated.upload.fields,
      new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9]),
      "image/jpeg",
    );

    const fileLink = await parse(
      await get(`/media-items/${initiated.mediaItemId}/file`),
      FileLinkSchema,
    );
    expect(fileLink.url).toMatch(/^https:\/\/storage\.invalid\/files\//);
    const fetched = await fetch(fileLink.url);
    expect(fetched.status).toBe(200);
    expect(new Uint8Array(await fetched.arrayBuffer())).toEqual(payloadBytes);

    // Seeded metadata-only item returns 404 on /file.
    expect((await get(`/media-items/${MEDIA_ITEM.lsActivity}/file`)).status).toBe(404);

    // Non-staff guardian cannot fetch until item is linked in a visible portfolio and cleared.
    expect((await get(`/media-items/${initiated.mediaItemId}/file`, USER.lsSunita)).status).toBe(
      404,
    );
    const baseEntry = mockDb.portfolioEntries.find((row) => row.id === PORTFOLIO_ENTRY.media)!;
    mockDb.portfolioEntries.push({
      ...baseEntry,
      id: "pfe-ls-uploaded",
      refId: initiated.mediaItemId,
    });
    const guardianLink = await parse(
      await get(`/media-items/${initiated.mediaItemId}/file`, USER.lsSunita),
      FileLinkSchema,
    );
    expect(guardianLink.url).toMatch(/^https:\/\/storage\.invalid\/files\//);

    // Withdrawing consent hides the file from the guardian at once.
    const ishaanConsent = mockDb.learnerMediaConsents.find(
      (row) => row.tenantId === ls && row.learnerId === LEARNER.lsIshaan,
    )!;
    mockDb.consents.find((row) => row.id === ishaanConsent.consentId)!.status = "withdrawn";
    expect((await get(`/media-items/${initiated.mediaItemId}/file`, USER.lsSunita)).status).toBe(
      404,
    );
  });

  it("enforces 403 / 404 / 400 / 422 check order and exports only /api/v1 routes", async () => {
    const validReq: MediaUploadRequest = {
      kind: "document",
      fileName: "report.pdf",
      contentType: "application/pdf",
      sizeBytes: 100,
      sha256: "a".repeat(64),
      capturedAt: "2026-07-06T05:01:00Z",
      taggedLearnerIds: [],
      visibility: "staff_only",
      caption: null,
      outcomeIds: [],
    };

    // Missing key -> 400.
    expect((await postUpload(validReq)).status).toBe(400);

    // Invalid body / unknown learner -> 422 without echoing submitted values.
    const badType = await postUpload(
      { ...validReq, kind: "photo", contentType: "image/gif", caption: "SECRET_CAPTION" },
      { key: "k-bad-type" },
    );
    expect(badType.status).toBe(422);
    const badText = await badType.text();
    expect(badText).not.toContain("image/gif");
    expect(badText).not.toContain("SECRET_CAPTION");

    const badLearner = await postUpload(
      { ...validReq, taggedLearnerIds: [LEARNER.rvMia] },
      { key: "k-bad-learner" },
    );
    expect(badLearner.status).toBe(422);
    expect(await badLearner.json()).toMatchObject({
      error: { details: [{ path: "taggedLearnerIds", message: "Invalid media upload field" }] },
    });

    // Staff permission without a staff role profile -> 404 before key check.
    const priya = mockDb.users.find((row) => row.id === USER.lsPriya)!;
    mockDb.roleProfiles = mockDb.roleProfiles.filter(
      (row) => row.personId !== priya.personId || row.kind !== "staff",
    );
    expect((await postUpload(validReq)).status).toBe(404);

    // Guardian lacks m91.media.manage -> 403 forbidden.
    const forbidden = await postUpload(validReq, { userId: USER.lsSunita });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "forbidden" } });

    // M91 disabled -> 403 module_disabled (before permission).
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== ls || row.moduleId !== "M91",
    );
    const disabled = await postUpload(validReq, { userId: USER.lsSunita });
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });

    // Route export contains the /api/v1 routes and excludes storage.invalid.
    const routes = mockRoutes(["M91"]);
    expect(routes).toContainEqual({ module: "M91", method: "POST", path: "/media-items/uploads" });
    expect(routes).toContainEqual({
      module: "M91",
      method: "POST",
      path: "/media-items/{id}/complete",
    });
    expect(routes).toContainEqual({ module: "M91", method: "GET", path: "/media-items/{id}/file" });
    expect(routes).toContainEqual({
      module: "M91",
      method: "POST",
      path: "/portfolios/{id}/exports",
    });
    expect(routes).toContainEqual({
      module: "M91",
      method: "GET",
      path: "/portfolio-exports/{id}/file",
    });
    expect(routes.every((route) => route.path.startsWith("/"))).toBe(true);
  });
});

describe("M91 portfolio export request and file-link handlers", () => {
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

  function postExport(
    portfolioId: string,
    body: unknown,
    options: { key?: string; userId?: string; tenantId?: string } = {},
  ) {
    const { key, userId = USER.lsPriya, tenantId = ls } = options;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
    };
    if (key !== undefined) headers["Idempotency-Key"] = key;
    return fetch(`http://localhost/api/v1/portfolios/${portfolioId}/exports`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  it("creates ready zip (7-day expiry) and queued pdf exports, replays keys and serves signed zip", async () => {
    const zipRes = await postExport(PORTFOLIO.lsIshaan, { format: "zip" }, { key: "exp-zip-1" });
    expect(zipRes.status).toBe(201);
    const zipText = await zipRes.text();
    expect(zipText).not.toContain("storageKey");
    const zipExport = PortfolioExportSchema.parse(JSON.parse(zipText));
    expect(zipExport.format).toBe("zip");
    expect(zipExport.status).toBe("ready");
    expect(zipExport.otherLearnersExcluded).toBe(true);
    expect(zipExport.readyAt).toBe(zipExport.requestedAt);
    expect(Date.parse(zipExport.expiresAt!) - Date.parse(zipExport.readyAt!)).toBe(SEVEN_DAYS_MS);

    // Same key + same body replays the exact same row; different body -> 409.
    const replayRes = await postExport(PORTFOLIO.lsIshaan, { format: "zip" }, { key: "exp-zip-1" });
    expect(replayRes.status).toBe(201);
    expect(await replayRes.json()).toEqual(zipExport);
    expect(
      (await postExport(PORTFOLIO.lsIshaan, { format: "pdf" }, { key: "exp-zip-1" })).status,
    ).toBe(409);

    // Ready, unexpired ZIP returns a signed storage.invalid link serving a ZIP attachment.
    const link = await parse(await get(`/portfolio-exports/${zipExport.id}/file`), FileLinkSchema);
    expect(link.url).toMatch(/^https:\/\/storage\.invalid\/files\//);
    const downloaded = await fetch(link.url);
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers.get("content-type")).toBe("application/zip");
    expect(downloaded.headers.get("content-disposition")).toBe(
      `attachment; filename="portfolio-${zipExport.id}.zip"`,
    );
    const zipBytes = new Uint8Array(await downloaded.arrayBuffer());
    expect(Array.from(zipBytes.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);

    // Guardian of Ishaan can fetch the ready export too.
    const guardianLink = await parse(
      await get(`/portfolio-exports/${zipExport.id}/file`, USER.lsSunita),
      FileLinkSchema,
    );
    expect(guardianLink.url).toMatch(/^https:\/\/storage\.invalid\/files\//);

    // PDF stays queued and returns 404 on /file.
    const pdfRes = await postExport(PORTFOLIO.lsIshaan, { format: "pdf" }, { key: "exp-pdf-1" });
    expect(pdfRes.status).toBe(201);
    const pdfExport = PortfolioExportSchema.parse(await pdfRes.json());
    expect(pdfExport.format).toBe("pdf");
    expect(pdfExport.status).toBe("queued");
    expect(pdfExport.readyAt).toBeNull();
    expect(pdfExport.expiresAt).toBeNull();
    expect(pdfExport.otherLearnersExcluded).toBe(true);
    expect((await get(`/portfolio-exports/${pdfExport.id}/file`)).status).toBe(404);

    // Expired export returns 404 on /file.
    const storedZip = mockDb.portfolioExports.find((row) => row.id === zipExport.id)!;
    storedZip.expiresAt = "2020-01-01T00:00:00Z";
    expect((await get(`/portfolio-exports/${zipExport.id}/file`)).status).toBe(404);
  });

  it("enforces guardian scope, 200-media limit, check order, body 422 and module 403", async () => {
    const zipRes = await postExport(PORTFOLIO.lsIshaan, { format: "zip" }, { key: "exp-scope" });
    expect(zipRes.status).toBe(201);
    const zipExport = PortfolioExportSchema.parse(await zipRes.json());

    // Guardian of another child (Kavya) -> 404 on both routes (before key check on POST).
    const kavya = mockDb.learners.find((row) => row.id === LEARNER.lsKavya)!;
    const kavyaRel = mockDb.guardianRelationships.find(
      (row) => row.tenantId === ls && row.learnerPersonId === kavya.personId,
    )!;
    signInAs(ls, USER.lsPriya, kavyaRel.guardianPersonId, "guardian");
    expect((await postExport(PORTFOLIO.lsIshaan, { format: "zip" })).status).toBe(404);
    expect((await get(`/portfolio-exports/${zipExport.id}/file`)).status).toBe(404);

    // Back to admin for validation, limit and check-order checks.
    resetMockDb();
    const freshZipRes = await postExport(
      PORTFOLIO.lsIshaan,
      { format: "zip" },
      { key: "exp-order" },
    );
    const freshZip = PortfolioExportSchema.parse(await freshZipRes.json());

    // Foreign tenant portfolio -> 404 before key check.
    expect((await postExport(PORTFOLIO.rvMia, { format: "zip" })).status).toBe(404);

    // Missing Idempotency-Key -> 400.
    const missingKey = await postExport(PORTFOLIO.lsIshaan, { format: "zip" });
    expect(missingKey.status).toBe(400);
    expect(await missingKey.json()).toMatchObject({ error: { code: "invalid_request" } });

    // Invalid body / extra key -> 422 with fixed message, never echoes input.
    const badFormat = await postExport(
      PORTFOLIO.lsIshaan,
      { format: "SECRET_FORMAT" },
      { key: "exp-bad-1" },
    );
    expect(badFormat.status).toBe(422);
    const badText = await badFormat.text();
    expect(badText).not.toContain("SECRET_FORMAT");
    expect(JSON.parse(badText)).toMatchObject({
      error: {
        code: "invalid_request",
        details: [{ path: "format", message: "Invalid portfolio export field" }],
      },
    });
    const extraKey = await postExport(
      PORTFOLIO.lsIshaan,
      { format: "zip", storageKey: "t/1/m91/obj" },
      { key: "exp-bad-2" },
    );
    expect(extraKey.status).toBe(422);
    expect(await extraKey.json()).toMatchObject({
      error: {
        details: [{ path: "body", message: "Invalid portfolio export field" }],
      },
    });

    // Over 200 media entries -> 422 at portfolio without creating an export.
    const baseMediaEntry = mockDb.portfolioEntries.find((row) => row.id === PORTFOLIO_ENTRY.media)!;
    const countBefore = mockDb.portfolioExports.length;
    for (let i = 0; i < 201; i += 1) {
      mockDb.portfolioEntries.push({ ...baseMediaEntry, id: `pfe-ls-bulk-${i}` });
    }
    const tooMany = await postExport(
      PORTFOLIO.lsIshaan,
      { format: "zip" },
      { key: "exp-too-many" },
    );
    expect(tooMany.status).toBe(422);
    expect(await tooMany.json()).toMatchObject({
      error: {
        code: "invalid_request",
        details: [{ path: "portfolio", message: "Invalid portfolio export field" }],
      },
    });
    expect(mockDb.portfolioExports).toHaveLength(countBefore);

    // Missing m91.portfolio.read -> 403 forbidden on both routes.
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.lsPriya);
    const forbiddenPost = await postExport(
      PORTFOLIO.lsIshaan,
      { format: "zip" },
      { key: "exp-forbid" },
    );
    expect(forbiddenPost.status).toBe(403);
    expect(await forbiddenPost.json()).toMatchObject({ error: { code: "forbidden" } });
    const forbiddenFile = await get(`/portfolio-exports/${freshZip.id}/file`);
    expect(forbiddenFile.status).toBe(403);
    expect(await forbiddenFile.json()).toMatchObject({ error: { code: "forbidden" } });

    // Module off -> 403 module_disabled (before permission) on both routes.
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== ls || row.moduleId !== "M91",
    );
    const disabledPost = await postExport(
      PORTFOLIO.lsIshaan,
      { format: "zip" },
      { key: "exp-disabled" },
    );
    expect(disabledPost.status).toBe(403);
    expect(await disabledPost.json()).toMatchObject({ error: { code: "module_disabled" } });
    const disabledFile = await get(`/portfolio-exports/${freshZip.id}/file`);
    expect(disabledFile.status).toBe(403);
    expect(await disabledFile.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
