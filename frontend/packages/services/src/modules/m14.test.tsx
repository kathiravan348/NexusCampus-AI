import { DEMO_PERSONAS, HOUSEHOLD, PERSON, USER } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { useAuthorisedPickups, useGuardianRelationships, useHouseholdPage } from "../index";
import { freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M14 hooks", () => {
  it("loads households and parses a masked court restriction", async () => {
    const teacher = DEMO_PERSONAS.find((persona) => persona.userId === USER.rvTom)!;
    signInAs(teacher);
    const { result } = renderHook(
      () => ({
        households: useHouseholdPage({}),
        relationships: useGuardianRelationships(PERSON.rvElla),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      expect(result.current.households.data?.items).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: HOUSEHOLD.rvBennett })]),
      );
      expect(result.current.relationships.data?.items).toMatchObject([
        { learnerPersonId: PERSON.rvElla, pickupRight: "court_restricted", courtOrderNote: null },
      ]);
    });
  });

  it("loads pickups for a teacher of the learner's campus, and none for another campus", async () => {
    const tom = DEMO_PERSONAS.find((persona) => persona.userId === USER.rvTom)!;
    signInAs({ ...tom, userId: USER.rvAmira });
    const near = renderHook(() => useAuthorisedPickups(PERSON.rvMia), {
      wrapper: wrapper({ db: freshDb() }),
    });
    await waitFor(() =>
      expect(near.result.current.data?.items).toMatchObject([{ learnerPersonId: PERSON.rvMia }]),
    );
    signInAs(tom);
    const far = renderHook(() => useAuthorisedPickups(PERSON.rvMia), {
      wrapper: wrapper({ db: freshDb() }),
    });
    await waitFor(() => expect(far.result.current.error).toMatchObject({ status: 404 }));
  });
});
