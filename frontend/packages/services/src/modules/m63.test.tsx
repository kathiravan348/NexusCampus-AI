import {
  SERVICE_DESK_AI_SUGGESTION,
  SERVICE_REQUEST,
  SERVICE_REQUEST_EVENT,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useServiceCatalogueItems,
  useServiceDeskAiSuggestions,
  useServiceRequest,
  useServiceRequestEvents,
  useServiceRequests,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M63 hooks", () => {
  it("loads all M63 service desk hooks and filters for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        catalogue: useServiceCatalogueItems(),
        requests: useServiceRequests(),
        request: useServiceRequest(SERVICE_REQUEST.rvTablet),
        noRequest: useServiceRequest(null),
        events: useServiceRequestEvents(),
        tabletEvents: useServiceRequestEvents(SERVICE_REQUEST.rvTablet),
        suggestions: useServiceDeskAiSuggestions(),
        tabletSuggestions: useServiceDeskAiSuggestions(SERVICE_REQUEST.rvTablet),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.catalogue.data?.total).toBe(2);
        expect(r.requests.data?.total).toBe(2);
        expect(r.request.data?.id).toBe(SERVICE_REQUEST.rvTablet);
        expect(r.noRequest.fetchStatus).toBe("idle");
        expect(r.events.data?.total).toBe(5);
        expect(r.tabletEvents.data?.items.map((item) => item.id)).toEqual([
          SERVICE_REQUEST_EVENT.rvTabletAssign,
          SERVICE_REQUEST_EVENT.rvTabletStart,
          SERVICE_REQUEST_EVENT.rvTabletEscalate,
        ]);
        expect(r.suggestions.data?.total).toBe(1);
        expect(r.tabletSuggestions.data?.items.map((item) => item.id)).toEqual([
          SERVICE_DESK_AI_SUGGESTION.rvTabletTriage,
        ]);
      },
      { timeout: 5000 },
    );
  });

  it("loads own requests and requester events for a learner and a guardian", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvOliver });
    const learner = renderHook(
      () => ({
        catalogue: useServiceCatalogueItems(),
        requests: useServiceRequests(),
        request: useServiceRequest(SERVICE_REQUEST.rvTablet),
        events: useServiceRequestEvents(SERVICE_REQUEST.rvTablet),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(learner.result.current.catalogue.data?.total).toBe(2);
        expect(learner.result.current.requests.data?.items.map((item) => item.id)).toEqual([
          SERVICE_REQUEST.rvTablet,
        ]);
        expect(learner.result.current.request.data?.id).toBe(SERVICE_REQUEST.rvTablet);
        expect(learner.result.current.events.data?.items.map((item) => item.id)).toEqual([
          SERVICE_REQUEST_EVENT.rvTabletStart,
        ]);
      },
      { timeout: 5000 },
    );

    signInAs({ ...ADMIN, tenantId: TENANT.littleSteps, userId: USER.lsSunita });
    const guardian = renderHook(
      () => ({
        requests: useServiceRequests(),
        events: useServiceRequestEvents(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        expect(guardian.result.current.requests.data?.items.map((item) => item.id)).toEqual([
          SERVICE_REQUEST.lsDietary,
        ]);
        expect(guardian.result.current.events.data?.items.map((item) => item.id)).toEqual([
          SERVICE_REQUEST_EVENT.lsDietaryComment,
          SERVICE_REQUEST_EVENT.lsDietaryResolved,
        ]);
      },
      { timeout: 5000 },
    );
  });
});
