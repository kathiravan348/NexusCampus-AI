import { CONTENT_ITEM, TENANT, USER, mockDb, resetMockDb } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiRequestError,
  sha256Hex,
  useCheckContentAccessibility,
  useContentAssetFileLink,
  useContentAssets,
  useContentAttempts,
  useContentItem,
  useContentItems,
  useCreateContentLesson,
  usePublishContentItem,
  useUpdateContentLesson,
  useUploadContentAsset,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("M31 hooks", () => {
  it("loads content, asset metadata and attempts for a selected item", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => {
        const items = useContentItems();
        const itemId =
          items.data?.items.find((row) => row.kind === "lesson" && row.status === "published")
            ?.id ?? null;
        return {
          items,
          item: useContentItem(itemId),
          assets: useContentAssets(),
          attempts: useContentAttempts(itemId),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const { items, item, assets, attempts } = result.current;
      expect(items.data?.total).toBe(3);
      expect(item.data).toMatchObject({ kind: "lesson", status: "published" });
      expect(assets.data?.total).toBe(6);
      expect(attempts.data?.total).toBe(1);
      expect(attempts.data?.items[0]?.contentItemId).toBe(item.data?.id);
    });
  });

  it("checks accessibility and publishes online, invalidating item and list queries", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const id = CONTENT_ITEM.rvDraftLesson;
    const { result } = renderHook(
      () => ({
        items: useContentItems(),
        item: useContentItem(id),
        check: useCheckContentAccessibility(),
        publish: usePublishContentItem(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.item.data?.status).toBe("draft"));

    await act(async () => {
      const checked = await result.current.check.mutateAsync(id);
      expect(checked.queued).toBe(false);
      if (!checked.queued) expect(checked.data.accessibility?.issues).toEqual([]);
    });

    await waitFor(() => expect(result.current.item.data?.accessibility?.issues).toEqual([]));

    await act(async () => {
      const published = await result.current.publish.mutateAsync(id);
      expect(published.queued).toBe(false);
      if (!published.queued) expect(published.data.status).toBe("published");
    });

    await waitFor(() => {
      expect(result.current.item.data?.status).toBe("published");
      const listed = result.current.items.data?.items.find((row) => row.id === id);
      expect(listed?.status).toBe("published");
    });
  });

  it("queues a lesson offline, syncs one draft, and refreshes its list and detail after editing", async () => {
    const scope = { tenantId: TENANT.riverside, userId: USER.rvAmira };
    signInAs({ ...ADMIN, ...scope });
    const db = freshDb();
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const title = "Paper folding";
    const input = {
      title,
      language: "en",
      outcomeIds: [],
      blocks: [{ type: "text" as const, markdown: "Fold once." }],
    };
    const { result } = renderHook(
      () => {
        const list = useContentItems();
        const id = list.data?.items.find((i) => i.title === title)?.id ?? null;
        return {
          list,
          detail: useContentItem(id),
          create: useCreateContentLesson(),
          update: useUpdateContentLesson(),
        };
      },
      { wrapper: wrapper({ db }) },
    );
    await act(async () =>
      expect((await result.current.create.mutateAsync(input)).queued).toBe(true),
    );
    expect(await listOutbox(db, scope)).toMatchObject([
      { operation: "content.create", payload: input },
    ]);
    expect(mockDb.contentItems.some((item) => item.title === title)).toBe(false);
    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(result.current.detail.data?.status).toBe("draft"));
    await waitFor(async () => expect(await listOutbox(db, scope)).toHaveLength(0));
    const id = result.current.detail.data!.id;
    await act(async () => {
      await result.current.update.mutateAsync({ id, input: { ...input, language: "hi" } });
    });
    await waitFor(() => {
      expect(result.current.detail.data?.language).toBe("hi");
      expect(result.current.list.data?.items.filter((item) => item.id === id)).toMatchObject([
        { language: "hi" },
      ]);
    });
  });

  it("queues a publish offline and syncs it when back online", async () => {
    const scope = { tenantId: TENANT.riverside, userId: USER.rvHelen };
    const id = CONTENT_ITEM.rvDraftLesson;
    signInAs({ ...ADMIN, ...scope });
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const db = freshDb();

    const { result } = renderHook(
      () => ({
        items: useContentItems(),
        item: useContentItem(id),
        publish: usePublishContentItem(),
      }),
      { wrapper: wrapper({ db }) },
    );

    await act(async () => {
      const outcome = await result.current.publish.mutateAsync(id);
      expect(outcome.queued).toBe(true);
    });

    expect(mockDb.contentItems.find((row) => row.id === id)?.status).toBe("draft");
    expect(await listOutbox(db, scope)).toMatchObject([
      {
        moduleId: "M31",
        operation: "content.publish",
        mergeRule: "lww-audited",
        idempotencyKey: expect.any(String),
        payload: id,
      },
    ]);

    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(async () => expect(await listOutbox(db, scope)).toHaveLength(0));
    await waitFor(() => {
      expect(result.current.item.data?.status).toBe("published");
      const listed = result.current.items.data?.items.find((row) => row.id === id);
      expect(listed?.status).toBe("published");
    });
  });

  it("queues an accessibility check offline and syncs it when back online", async () => {
    const scope = { tenantId: TENANT.riverside, userId: USER.rvHelen };
    const id = CONTENT_ITEM.rvDraftLesson;
    signInAs({ ...ADMIN, ...scope });
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const db = freshDb();

    const { result } = renderHook(
      () => ({
        item: useContentItem(id),
        check: useCheckContentAccessibility(),
      }),
      { wrapper: wrapper({ db }) },
    );

    await act(async () => {
      const outcome = await result.current.check.mutateAsync(id);
      expect(outcome.queued).toBe(true);
    });

    expect(await listOutbox(db, scope)).toMatchObject([
      {
        moduleId: "M31",
        operation: "content.accessibility-check",
        mergeRule: "lww-audited",
        idempotencyKey: expect.any(String),
        payload: id,
      },
    ]);

    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(async () => expect(await listOutbox(db, scope)).toHaveLength(0));
    await waitFor(() => expect(result.current.item.data?.accessibility?.issues).toEqual([]));
  });

  it("uploads a PNG stripped of tEXt in three ordered calls, leaves SVG untouched, and fetches uncached file links", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const chunk = (type: string, data: Uint8Array) => {
      const out = new Uint8Array(12 + data.byteLength);
      new DataView(out.buffer).setUint32(0, data.byteLength, false);
      for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8);
      return out;
    };
    const pngBytes = Uint8Array.from([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...chunk("IHDR", new Uint8Array(13)),
      ...chunk("tEXt", new TextEncoder().encode("Author\0secret-exif")),
      ...chunk("IDAT", new Uint8Array([0x78, 0x9c, 0x63, 0, 0, 0, 2, 0, 1])),
      ...chunk("IEND", new Uint8Array(0)),
    ]);
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(`${init?.method ?? "GET"} ${url}`);
      return realFetch(input, init);
    });
    const { result } = renderHook(
      () => ({
        qc: useQueryClient(),
        assets: useContentAssets(),
        upload: useUploadContentAsset(),
        fileLink: useContentAssetFileLink(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.assets.data?.total).toBe(6));
    calls.length = 0;
    const png = await act(() =>
      result.current.upload.mutateAsync({
        file: new Blob([pngBytes], { type: "image/png" }),
        kind: "image",
        fileName: "strip.png",
      }),
    );
    expect(calls.slice(0, 3)).toEqual([
      expect.stringMatching(/^POST .*\/api\/v1\/content-assets\/uploads$/),
      expect.stringMatching(/^POST https:\/\/storage\.invalid\/m31\/uploads\//),
      expect.stringMatching(new RegExp(`^POST .*/api/v1/content-assets/${png.id}/complete$`)),
    ]);
    expect(png.sizeBytes).toBeLessThan(pngBytes.byteLength);
    expect(png.sha256).not.toBe(await sha256Hex(pngBytes));
    await waitFor(() => expect(result.current.assets.data?.total).toBe(7));
    const link1 = await act(() => result.current.fileLink.mutateAsync(png.id));
    const link2 = await act(() => result.current.fileLink.mutateAsync(png.id));
    expect(link1.url).not.toBe(link2.url);
    expect(
      result.current.qc
        .getQueryCache()
        .getAll()
        .some(
          (q) =>
            JSON.stringify(q.queryKey).includes("file") ||
            JSON.stringify(q.state.data).includes(link1.url),
        ),
    ).toBe(false);
    const body = new TextDecoder().decode(await (await fetch(link1.url)).arrayBuffer());
    expect(body).not.toContain("tEXt");
    expect(body).not.toContain("secret-exif");

    const svgBytes = new TextEncoder().encode("<svg><metadata>keep</metadata></svg>");
    const svg = await act(() =>
      result.current.upload.mutateAsync({
        file: new Blob([svgBytes], { type: "image/svg+xml" }),
        kind: "image",
        fileName: "diagram.svg",
      }),
    );
    expect(svg.sizeBytes).toBe(svgBytes.byteLength);
    expect(svg.sha256).toBe(await sha256Hex(svgBytes));
  });

  it("refuses offline asset uploads without queueing and surfaces 422 errors", async () => {
    const scope = { tenantId: TENANT.riverside, userId: USER.rvHelen };
    signInAs({ ...ADMIN, ...scope });
    const db = freshDb();
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderHook(() => useUploadContentAsset(), { wrapper: wrapper({ db }) });
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "application/pdf" });
    await expect(
      act(() =>
        result.current.mutateAsync({ file: blob, kind: "document", fileName: "notes.pdf" }),
      ),
    ).rejects.toThrow("Connect to save");
    expect(await listOutbox(db, scope)).toHaveLength(0);
    online.mockReturnValue(true);
    let err: unknown;
    await act(async () => {
      try {
        await result.current.mutateAsync({
          file: blob,
          kind: "document",
          fileName: "wrong.svg",
          contentType: "image/svg+xml",
        });
      } catch (caught) {
        err = caught;
      }
    });
    expect(err).toBeInstanceOf(ApiRequestError);
    expect((err as ApiRequestError).status).toBe(422);
  });
});
