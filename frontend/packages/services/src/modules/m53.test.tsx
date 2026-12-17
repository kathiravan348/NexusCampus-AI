import { TENANT, USER } from "@nexus/mocks";
import { useIsRestoring } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  useAllocationSuggestions,
  useBedAllocations,
  useHostelBlocks,
  useHostelRooms,
  useMessSubscriptions,
  useOutPasses,
  useRollCallMarks,
  useRollCalls,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M53 hooks", () => {
  it("loads each hostel endpoint with the supplied filters", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const blockId = "m53hb-rv-main";
    const rollCallId = "m53rc-rv-night";
    const roomId = "m53hr-rv-main-ground";
    const { result } = renderHook(
      () => ({
        blocks: useHostelBlocks({ active: true }),
        rooms: useHostelRooms({ blockId }),
        allocations: useBedAllocations({ roomId, status: "active" }),
        calls: useRollCalls({ blockId, kind: "night" }),
        marks: useRollCallMarks(rollCallId),
        passes: useOutPasses({ status: "approved" }),
        subscriptions: useMessSubscriptions({ blockId }),
        suggestions: useAllocationSuggestions({ blockId, decision: "pending" }),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.blocks.data?.items.map((row) => row.id)).toEqual(["m53hb-rv-annex", blockId]);
        expect(hooks.rooms.data?.items.map((row) => row.id)).toEqual([
          "m53hr-rv-main-first",
          "m53hr-rv-main-second",
          roomId,
        ]);
        expect(hooks.allocations.data?.items.map((row) => row.id)).toEqual(["m53ba-rv-first"]);
        expect(hooks.calls.data?.items.map((row) => row.id)).toEqual([rollCallId]);
        expect(hooks.marks.data?.items.map((row) => row.id)).toEqual([
          "m53rm-rv-absent",
          "m53rm-rv-on-leave",
          "m53rm-rv-correction",
        ]);
        expect(hooks.passes.data?.items.map((row) => row.id)).toEqual(["m53op-rv-approved"]);
        expect(hooks.subscriptions.data?.items.map((row) => row.id)).toEqual([
          "m53ms-rv-first",
          "m53ms-rv-second",
        ]);
        expect(hooks.suggestions.data?.items.map((row) => row.id)).toEqual(["m53as-rv-pending"]);
      },
      { timeout: 5000 },
    );
  });

  it.each([null, ""])("keeps marks idle without a roll call id (%s)", async (rollCallId) => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({ restoring: useIsRestoring(), marks: useRollCallMarks(rollCallId) }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
    expect(result.current.marks.fetchStatus).toBe("idle");
    expect(result.current.marks.status).toBe("pending");
  });
});
