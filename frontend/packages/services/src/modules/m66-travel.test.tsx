import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TRIP } from "@nexus/mocks";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";
import { useTripTravel } from "./m66-travel";

startMockServer();

describe("m66-travel service hooks", () => {
  it("loads trip travel view with unconfigured rule by default", async () => {
    signInAs(ADMIN);
    const db = freshDb();
    const { result } = renderHook(() => useTripTravel(TRIP.ls.garden), {
      wrapper: wrapper({ db }),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.ruleStatus).toBe("unconfigured");
  });
});
