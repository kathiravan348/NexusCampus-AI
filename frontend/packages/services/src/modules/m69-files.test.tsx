import { LEARNER, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { useQueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  useInternationalFileLink,
  useRequestCreditTransfer,
  useUploadInternationalFile,
} from "./m69-files";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

it("uploads a international file and obtains a transient signed link", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      upload: useUploadInternationalFile(),
      link: useInternationalFileLink(),
      cache: useQueryClient(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await act(async () => {
    const row = await result.current.upload.mutateAsync({
      file: new Blob(["%PDF"], { type: "application/pdf" }),
      learnerId: LEARNER.rvLeo,
      purpose: "passport",
    });
    expect(row.sizeBytes).toBe(4);
    const link = await result.current.link.mutateAsync(row.id);
    expect(link.url).toContain("https://storage.invalid/m69/files/");
    expect(result.current.cache.getQueryCache().getAll()).toHaveLength(0);
  });
});

it("refuses to upload offline", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(() => useUploadInternationalFile(), {
    wrapper: wrapper({ db: freshDb() }),
  });
  await act(async () => {
    await expect(
      result.current.mutateAsync({
        file: new Blob(["%PDF"], { type: "application/pdf" }),
        learnerId: LEARNER.rvLeo,
        purpose: "passport",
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
      upload: useUploadInternationalFile(),
      link: useInternationalFileLink(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await act(async () => {
    const row = await result.current.upload.mutateAsync({
      file: new Blob([jpeg], { type: "image/jpeg" }),
      learnerId: LEARNER.rvLeo,
      purpose: "passport",
    });
    expect(row.sizeBytes).toBe(stripped.length);
    const signed = await result.current.link.mutateAsync(row.id);
    const response = await fetch(signed.url);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(stripped);
  });
});

it("requests a credit transfer with uploaded evidence", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      upload: useUploadInternationalFile(),
      request: useRequestCreditTransfer(),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await act(async () => {
    const evidence = await result.current.upload.mutateAsync({
      file: new Blob(["%PDF"], { type: "application/pdf" }),
      learnerId: LEARNER.rvLeo,
      purpose: "transfer_evidence",
    });
    const row = await result.current.request.mutateAsync({
      learnerId: LEARNER.rvLeo,
      exchangeEnrolmentId: null,
      externalInstitution: "Example institution",
      externalCourse: "Example course",
      externalCredits: 4,
      mappedCourseId: null,
      evidenceFileIds: [evidence.id],
    });
    expect(row.status).toBe("requested");
  });
  await waitFor(() => expect(result.current.request.isSuccess).toBe(true), { timeout: 5000 });
});
