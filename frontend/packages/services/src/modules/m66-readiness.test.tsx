import { TRIP } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";
import { useTripMessages, useTripReadiness } from "./m66-readiness";

startMockServer();

describe("m66-readiness service hooks (NEX-837)", () => {
  it("loads the open items of a trip and an empty message list for staff", async () => {
    signInAs(ADMIN);
    const { result } = renderHook(
      () => ({
        ready: useTripReadiness(TRIP.ls.garden),
        messages: useTripMessages(TRIP.ls.garden),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.ready.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.messages.isSuccess).toBe(true));
    expect(result.current.ready.data?.ready).toBe(false);
    expect(result.current.messages.data?.items).toEqual([]);
  });
});
