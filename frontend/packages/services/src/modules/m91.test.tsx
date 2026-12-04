import { LEARNER, PORTFOLIO, TENANT, USER, mockDb, resetMockDb } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiRequestError,
  useAnswerMediaConsent,
  useLearnerMediaConsents,
  useMediaFileLink,
  useMediaItems,
  usePortfolio,
  usePortfolioEntries,
  usePortfolioExportFileLink,
  usePortfolioExports,
  usePortfolios,
  useRequestPortfolioExport,
  useUploadMediaItem,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("M91 hooks", () => {
  it("loads media items, learner media consents, portfolios, entries and exports", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const { result } = renderHook(
      () => {
        const media = useMediaItems();
        const consents = useLearnerMediaConsents();
        const portfolios = usePortfolios();
        const consentLearnerId = consents.data?.items[0]?.learnerId ?? null;
        const firstPortfolio = portfolios.data?.items[0];
        const portfolioId = firstPortfolio?.id ?? null;
        const portfolioLearnerId = firstPortfolio?.learnerId ?? null;
        return {
          media,
          consents,
          consentsByLearner: useLearnerMediaConsents(consentLearnerId),
          portfolios,
          portfoliosByLearner: usePortfolios(portfolioLearnerId),
          portfolio: usePortfolio(portfolioId),
          entries: usePortfolioEntries(portfolioId),
          exportsQuery: usePortfolioExports(portfolioId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const {
        media,
        consents,
        consentsByLearner,
        portfolios,
        portfoliosByLearner,
        portfolio,
        entries,
        exportsQuery,
      } = result.current;
      expect(media.data?.total).toBe(2);
      expect(consents.data?.total).toBe(2);
      expect(consentsByLearner.data?.items).toHaveLength(1);
      expect(portfolios.data?.total).toBe(1);
      expect(portfoliosByLearner.data?.items).toHaveLength(1);
      expect(portfolio.data?.visibility).toBe("learner_and_family");
      expect(entries.data?.total).toBe(2);
      expect(exportsQuery.data?.total).toBe(2);
    });
  });

  it("sends idempotency keys and refreshes both learner media consent lists", async () => {
    const ishaan = mockDb.learners.find((row) => row.id === LEARNER.lsIshaan)!;
    const rel = mockDb.guardianRelationships.find(
      (row) => row.tenantId === TENANT.littleSteps && row.learnerPersonId === ishaan.personId,
    )!;
    mockDb.users.find((row) => row.id === USER.lsPriya)!.personId = rel.guardianPersonId;
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { result } = renderHook(
      () => ({
        allConsents: useLearnerMediaConsents(),
        learnerConsents: useLearnerMediaConsents(LEARNER.lsIshaan),
        answer: useAnswerMediaConsent(LEARNER.lsIshaan),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    const allStatus = () => {
      const items = result.current.allConsents.data?.items ?? [];
      return items.find((row) => row.learnerId === LEARNER.lsIshaan)?.status;
    };

    await waitFor(() => {
      expect(result.current.allConsents.isSuccess).toBe(true);
      expect(result.current.learnerConsents.isSuccess).toBe(true);
    });
    expect(result.current.learnerConsents.data?.items[0]?.status).toBe("allowed");
    expect(allStatus()).toBe("allowed");

    await act(async () => {
      await result.current.answer.mutateAsync({ status: "opted_out" });
    });
    await waitFor(() => {
      expect(result.current.learnerConsents.data?.items[0]?.status).toBe("opted_out");
      expect(allStatus()).toBe("opted_out");
    });

    await act(async () => {
      await result.current.answer.mutateAsync({ status: "allowed" });
    });
    await waitFor(() => {
      expect(result.current.learnerConsents.data?.items[0]?.status).toBe("allowed");
      expect(allStatus()).toBe("allowed");
    });

    const writeKeys = fetchSpy.mock.calls.flatMap(([request, init]) => {
      const source = request instanceof Request ? request : undefined;
      if ((init?.method ?? source?.method) !== "PUT") return [];
      return [new Headers(init?.headers ?? source?.headers).get("Idempotency-Key")];
    });
    expect(writeKeys).toEqual([expect.stringMatching(/\S/), expect.stringMatching(/\S/)]);
    expect(new Set(writeKeys).size).toBe(2);
  });

  it("lets a guardian read their own child's media-sharing answer (D93)", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsSunita });
    const { result } = renderHook(() => useLearnerMediaConsents(LEARNER.lsIshaan), {
      wrapper: wrapper({ db: freshDb() }),
    });
    await waitFor(() =>
      expect(result.current.data?.items.map((row) => row.learnerId)).toEqual([LEARNER.lsIshaan]),
    );
  });

  it("strips photo metadata, hits the three upload calls in order, refreshes media items and fetches a signed link", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        media: useMediaItems(),
        upload: useUploadMediaItem(),
        fileLink: useMediaFileLink(),
      }),
      { wrapper: wrapper({ db }) },
    );

    await waitFor(() => expect(result.current.media.data?.total).toBe(2));

    // Minimal valid JPEG with a COM segment ("GPS_SECRET") that must be stripped before hashing/uploading.
    const secret = new TextEncoder().encode("GPS_SECRET");
    const comLen = secret.byteLength + 2;
    const jpegWithComment = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xfe,
      (comLen >> 8) & 0xff,
      comLen & 0xff,
      ...secret,
      0xff,
      0xc0,
      0x00,
      0x0b,
      8,
      0,
      1,
      0,
      1,
      1,
      1,
      0x11,
      0,
      0xff,
      0xda,
      0x00,
      0x08,
      1,
      1,
      0,
      0,
      63,
      0,
      0x12,
      0x34,
      0xff,
      0xd9,
    ]);

    const uploaded = await act(async () =>
      result.current.upload.mutateAsync({
        file: new Blob([jpegWithComment], { type: "image/jpeg" }),
        kind: "photo",
        fileName: "blocks.jpg",
        contentType: "image/jpeg",
        capturedAt: "2026-07-06T05:01:00Z",
        taggedLearnerIds: [LEARNER.lsIshaan],
        visibility: "tagged_families",
        caption: "Tower of blocks.",
        outcomeIds: [],
      }),
    );

    expect(uploaded.fileName).toBe("blocks.jpg");
    expect(uploaded.sizeBytes).toBeLessThan(jpegWithComment.byteLength);
    await waitFor(() => expect(result.current.media.data?.total).toBe(3));

    const postUrls = fetchSpy.mock.calls.flatMap(([req, init]) => {
      const method = init?.method ?? (req instanceof Request ? req.method : "GET");
      if (method !== "POST") return [];
      return [req instanceof Request ? req.url : String(req)];
    });
    expect(postUrls).toEqual([
      expect.stringMatching(/\/api\/v1\/media-items\/uploads$/),
      expect.stringMatching(/^https:\/\/storage\.invalid\/uploads\//),
      expect.stringMatching(new RegExp(`/api/v1/media-items/${uploaded.id}/complete$`)),
    ]);

    const link = await act(async () => result.current.fileLink.mutateAsync(uploaded.id));
    expect(link.url).toMatch(/^https:\/\/storage\.invalid\/files\//);
    // Stored bytes in storage.invalid have no secret comment.
    const downloaded = new Uint8Array(await (await fetch(link.url)).arrayBuffer());
    expect(new TextDecoder("latin1").decode(downloaded)).not.toContain("GPS_SECRET");
    // Signed link is never written to localStorage, sessionStorage or offline IndexedDB.
    expect(JSON.stringify(localStorage)).not.toContain(link.url);
    expect(JSON.stringify(sessionStorage)).not.toContain(link.url);
    expect(await db.outbox.count()).toBe(0);
  });

  it("refuses offline uploads without queueing, rejects broken photos before fetching and surfaces 422 errors", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        media: useMediaItems(),
        upload: useUploadMediaItem(),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.media.isSuccess).toBe(true));
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const pdfBlob = new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], {
      type: "application/pdf",
    });

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const offlineErr = await act(async () =>
      result.current.upload
        .mutateAsync({
          file: pdfBlob,
          kind: "document",
          fileName: "sheet.pdf",
          contentType: "application/pdf",
          capturedAt: "2026-07-06T05:01:00Z",
          taggedLearnerIds: [],
          visibility: "staff_only",
          caption: null,
          outcomeIds: [],
        })
        .catch((e: unknown) => e),
    );
    expect(offlineErr).toBeInstanceOf(Error);
    expect((offlineErr as Error).message).toBe("Connect to save");
    expect(await db.outbox.count()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();

    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const brokenErr = await act(async () =>
      result.current.upload
        .mutateAsync({
          file: new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" }),
          kind: "photo",
          fileName: "broken.jpg",
          contentType: "image/jpeg",
          capturedAt: "2026-07-06T05:01:00Z",
          taggedLearnerIds: [],
          visibility: "staff_only",
          caption: null,
          outcomeIds: [],
        })
        .catch((e: unknown) => e),
    );
    expect(brokenErr).toBeInstanceOf(Error);
    expect(fetchSpy).not.toHaveBeenCalled();

    const validationErr = await act(async () =>
      result.current.upload
        .mutateAsync({
          file: pdfBlob,
          kind: "document",
          fileName: "sheet.pdf",
          contentType: "application/pdf",
          capturedAt: "2026-07-06T05:01:00Z",
          taggedLearnerIds: ["learner-does-not-exist"],
          visibility: "staff_only",
          caption: null,
          outcomeIds: [],
        })
        .catch((e: unknown) => e),
    );
    expect(validationErr).toBeInstanceOf(ApiRequestError);
    expect((validationErr as ApiRequestError).status).toBe(422);
    expect((validationErr as ApiRequestError).error.details).toEqual([
      { path: "taggedLearnerIds", message: "Invalid media upload field" },
    ]);
  });

  it("requests zip and pdf portfolio exports with idempotency keys, refreshes exports and fetches a signed link", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        exportsQuery: usePortfolioExports(PORTFOLIO.lsIshaan),
        requestExport: useRequestPortfolioExport(PORTFOLIO.lsIshaan),
        exportFileLink: usePortfolioExportFileLink(),
      }),
      { wrapper: wrapper({ db }) },
    );

    await waitFor(() => expect(result.current.exportsQuery.data?.total).toBe(2));

    const zip = await act(async () => result.current.requestExport.mutateAsync({ format: "zip" }));
    expect(zip.format).toBe("zip");
    expect(zip.status).toBe("ready");
    expect(zip.otherLearnersExcluded).toBe(true);
    await waitFor(() => expect(result.current.exportsQuery.data?.total).toBe(3));

    const pdf = await act(async () => result.current.requestExport.mutateAsync({ format: "pdf" }));
    expect(pdf.format).toBe("pdf");
    expect(pdf.status).toBe("queued");
    await waitFor(() => expect(result.current.exportsQuery.data?.total).toBe(4));

    const postKeys = fetchSpy.mock.calls.flatMap(([request, init]) => {
      const source = request instanceof Request ? request : undefined;
      if ((init?.method ?? source?.method) !== "POST") return [];
      return [new Headers(init?.headers ?? source?.headers).get("Idempotency-Key")];
    });
    expect(postKeys).toEqual([expect.stringMatching(/\S/), expect.stringMatching(/\S/)]);
    expect(new Set(postKeys).size).toBe(2);

    const link = await act(async () => result.current.exportFileLink.mutateAsync(zip.id));
    expect(link.url).toMatch(/^https:\/\/storage\.invalid\/files\//);
    const downloaded = await fetch(link.url);
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers.get("content-type")).toBe("application/zip");
    expect(JSON.stringify(localStorage)).not.toContain(link.url);
    expect(JSON.stringify(sessionStorage)).not.toContain(link.url);
    expect(await db.outbox.count()).toBe(0);

    const queuedErr = await act(async () =>
      result.current.exportFileLink.mutateAsync(pdf.id).catch((e: unknown) => e),
    );
    expect(queuedErr).toBeInstanceOf(ApiRequestError);
    expect((queuedErr as ApiRequestError).status).toBe(404);
  });

  it("refuses offline portfolio export requests without queueing or fetching", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsPriya });
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        exportsQuery: usePortfolioExports(PORTFOLIO.lsIshaan),
        requestExport: useRequestPortfolioExport(PORTFOLIO.lsIshaan),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.exportsQuery.isSuccess).toBe(true));

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const offlineErr = await act(async () =>
      result.current.requestExport.mutateAsync({ format: "zip" }).catch((e: unknown) => e),
    );
    expect(offlineErr).toBeInstanceOf(Error);
    expect((offlineErr as Error).message).toBe("Connect to save");
    expect(await db.outbox.count()).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
