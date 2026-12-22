import { EDGE_NODE, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useEdgeEnrolments, useEdgeNodeHealth, useEdgeNodes, useEdgeSyncConflicts } from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M79 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      nodes: useEdgeNodes(),
      health: useEdgeNodeHealth({ syncState: "behind" }),
      enrolments: useEdgeEnrolments({ nodeId: EDGE_NODE.rvNorth }),
      conflicts: useEdgeSyncConflicts({ status: "open" }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.nodes.data?.total).toBe(2);
      expect(r.health.data?.total).toBe(1);
      expect(r.enrolments.data?.total).toBe(1);
      expect(r.conflicts.data?.total).toBe(2);
    },
    { timeout: 5000 },
  );
});
