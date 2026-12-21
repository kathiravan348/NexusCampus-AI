import { TENANT, USER, resetMockDb } from "@nexus/mocks";
import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useUploadWellbeingFile, useWellbeingFileLink } from "./m62-files";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

it("uploads a PIA file and obtains a transient signed link", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const { result } = renderHook(
    () => ({
      upload: useUploadWellbeingFile(),
      link: useWellbeingFileLink(),
      cache: useQueryClient(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await act(async () => {
    const row = await result.current.upload.mutateAsync(
      new Blob(["%PDF"], { type: "application/pdf" }),
    );
    expect(row.purpose).toBe("pia");
    expect(row.sizeBytes).toBe(4);
    const link = await result.current.link.mutateAsync(row.id);
    expect(link.url).toContain("https://storage.invalid/m62/file");
    expect(result.current.cache.getQueryCache().getAll()).toHaveLength(0);
  });

  const urls = fetchSpy.mock.calls.map(([req]) => (req instanceof Request ? req.url : String(req)));
  expect(urls.some((u) => u.endsWith("/wellbeing-files/uploads"))).toBe(true);
  expect(urls.some((u) => /\/wellbeing-files\/[^/]+\/complete$/.test(u))).toBe(true);
  expect(urls.some((u) => /\/wellbeing-files\/[^/]+\/file$/.test(u))).toBe(true);

  const initiateCall = fetchSpy.mock.calls.find(([req]) =>
    (req instanceof Request ? req.url : String(req)).endsWith("/wellbeing-files/uploads"),
  )!;
  const body = JSON.parse(
    initiateCall[0] instanceof Request
      ? await initiateCall[0].clone().text()
      : String(initiateCall[1]?.body ?? ""),
  ) as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(["contentType", "purpose", "sha256", "sizeBytes"]);
  expect(body["purpose"]).toBe("pia");
  expect(body["contentType"]).toBe("application/pdf");
  expect(body["sizeBytes"]).toBe(4);
});

it("refuses to upload offline", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useUploadWellbeingFile(), {
    wrapper: wrapper({ db: freshDb() }),
  });
  await act(async () => {
    await expect(
      result.current.mutateAsync(new Blob(["%PDF"], { type: "application/pdf" })),
    ).rejects.toThrow("Connect to save");
  });
});

it("strips JPEG metadata before hashing and sends only the stripped bytes", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const jpeg = new Uint8Array([255, 216, 255, 254, 0, 5, 65, 66, 67, 255, 218, 0, 2, 17, 255, 217]);
  const stripped = new Uint8Array([255, 216, 255, 218, 0, 2, 17, 255, 217]);
  const { result } = renderHook(
    () => ({
      upload: useUploadWellbeingFile(),
      link: useWellbeingFileLink(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await act(async () => {
    const row = await result.current.upload.mutateAsync(new Blob([jpeg], { type: "image/jpeg" }));
    expect(row.sizeBytes).toBe(stripped.length);
    const signed = await result.current.link.mutateAsync(row.id);
    const response = await fetch(signed.url);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(stripped);
  });
});
