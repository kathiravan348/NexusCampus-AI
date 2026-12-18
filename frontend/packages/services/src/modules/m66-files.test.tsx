import { LEARNER, TENANT, USER, mockDb, resetMockDb } from "@nexus/mocks";
import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useTripConsentFileLink, useUploadTripConsentFile } from "./m66-files";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

function tripId() {
  return mockDb.trips.find(
    (t) => t.tenantId === TENANT.riverside && t.learnerIds.includes(LEARNER.rvLeo),
  )!.id;
}

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

it("uploads a trip consent file and obtains a transient signed link", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      upload: useUploadTripConsentFile(),
      link: useTripConsentFileLink(),
      cache: useQueryClient(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await act(async () => {
    const row = await result.current.upload.mutateAsync({
      file: new Blob(["%PDF"], { type: "application/pdf" }),
      learnerId: LEARNER.rvLeo,
      tripId: tripId(),
    });
    expect(row.sizeBytes).toBe(4);
    const link = await result.current.link.mutateAsync(row.id);
    expect(link.url).toContain("https://storage.invalid/m66/files/");
    expect(result.current.cache.getQueryCache().getAll()).toHaveLength(0);
  });
});

it("refuses to upload offline", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useUploadTripConsentFile(), {
    wrapper: wrapper({ db: freshDb() }),
  });
  await act(async () => {
    await expect(
      result.current.mutateAsync({
        file: new Blob(["%PDF"], { type: "application/pdf" }),
        learnerId: LEARNER.rvLeo,
        tripId: tripId(),
      }),
    ).rejects.toThrow("Connect to save");
  });
});

it("strips JPEG metadata before hashing and sends only the stripped bytes", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const jpeg = new Uint8Array([255, 216, 255, 254, 0, 5, 65, 66, 67, 255, 218, 0, 2, 17, 255, 217]);
  const stripped = new Uint8Array([255, 216, 255, 218, 0, 2, 17, 255, 217]);
  const { result } = renderHook(
    () => ({
      upload: useUploadTripConsentFile(),
      link: useTripConsentFileLink(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await act(async () => {
    const row = await result.current.upload.mutateAsync({
      file: new Blob([jpeg], { type: "image/jpeg" }),
      learnerId: LEARNER.rvLeo,
      tripId: tripId(),
    });
    expect(row.sizeBytes).toBe(stripped.length);
    const signed = await result.current.link.mutateAsync(row.id);
    const response = await fetch(signed.url);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(stripped);
  });
});
