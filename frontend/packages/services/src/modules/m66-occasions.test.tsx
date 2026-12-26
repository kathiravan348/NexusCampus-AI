import { CAMPUS_EVENT, DEMO_PERSONAS, TENANT, USER } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { freshDb, signInAs, startMockServer, wrapper } from "../test-utils";
import { useTripOccasionPrefill } from "./m66-occasions";

startMockServer();

describe("m66-occasions service hooks (NEX-836)", () => {
  it("loads an event occasion prefill for trip managers", async () => {
    const db = freshDb();
    const rvAdmin = DEMO_PERSONAS.find(
      (p) => p.tenantId === TENANT.riverside && p.userId === USER.rvHelen,
    )!;
    signInAs(rvAdmin);
    const { result } = renderHook(
      () => useTripOccasionPrefill("event", CAMPUS_EVENT.rv.alumniConcert, true),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.occasionKind).toBe("event");
    expect(result.current.data?.suggestedTitle).toBe("Winter Alumni Concert");
    expect(result.current.data?.learnerIds.length).toBeGreaterThan(0);
  });
});
