import { listOutbox } from "@nexus/offline";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NeedsConnectionError } from "../mutation";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";
import { useRecordTripMovement } from "./m66-movements";

startMockServer();

afterEach(() => {
  vi.restoreAllMocks();
});

describe("m66-movements service hooks", () => {
  it("refuses offline handovers without queueing, while queueing offline hospital movements", async () => {
    signInAs(ADMIN);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    const db = freshDb();
    const scope = { tenantId: ADMIN.tenantId, userId: ADMIN.userId };
    const { result } = renderHook(() => useRecordTripMovement(), { wrapper: wrapper({ db }) });

    await expect(
      act(async () =>
        result.current.mutateAsync({
          tripId: "trip-1",
          tripVersion: 1,
          checkpointId: "cp-1",
          personKind: "learner",
          personRefId: "lrn-1",
          kind: "handed_over",
          collectorKind: "guardian",
          collectorRefId: "per-1",
          verification: "photo_id",
          recordedAt: "2026-12-12T10:00:00Z",
          clientId: "11111111-1111-4111-8111-111111111111",
          deviceId: "dev-1",
        }),
      ),
    ).rejects.toBeInstanceOf(NeedsConnectionError);
    expect(await listOutbox(db, scope)).toHaveLength(0);

    const queued = await act(async () =>
      result.current.mutateAsync({
        tripId: "trip-1",
        tripVersion: 1,
        checkpointId: "cp-1",
        personKind: "learner",
        personRefId: "lrn-1",
        kind: "hospital",
        accompanyingStaffProfileId: "rp-1",
        recordedAt: "2026-12-12T10:05:00Z",
        clientId: "22222222-2222-4222-8222-222222222222",
        deviceId: "dev-1",
      }),
    );
    expect(queued.queued).toBe(true);
    expect(await listOutbox(db, scope)).toHaveLength(1);
  });
});
