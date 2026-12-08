import {
  PERSON,
  ROLE_PROFILES,
  SERVICE_CATALOGUE_ITEM,
  SERVICE_DESK_AI_SUGGESTION,
  SERVICE_REQUEST,
  SERVICE_REQUEST_EVENT,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAssignServiceRequest,
  useCommentServiceRequest,
  useDecideServiceAiSuggestion,
  useRaiseServiceRequest,
  useServiceCatalogueItems,
  useServiceDeskAiSuggestions,
  useServiceRequest,
  useServiceRequestEvents,
  useServiceRequests,
  useSetServiceRequestStatus,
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

const T = { timeout: 5000 };
const staffId = (tenantId: string, personId: string) =>
  ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  )!.id;

describe("M63 write hooks", () => {
  it("queues requests offline and rejects offline grievances without queuing", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvOliver });
    const db = freshDb();
    const { result } = renderHook(
      () => ({
        requests: useServiceRequests(),
        raise: useRaiseServiceRequest(),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.requests.data?.total).toBe(1), T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.filter(
        ([req, init]) => (init?.method ?? (req instanceof Request ? req.method : null)) === "POST",
      );
    try {
      reachable.mockReturnValue(false);
      await expect(
        result.current.raise.mutateAsync({
          clientId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          kind: "grievance",
          catalogueItemId: null,
          anonymous: true,
          subject: "Private grievance",
          body: "Never write this to IndexedDB.",
          namedPersonIds: [PERSON.rvTom],
          attachmentFileIds: [],
        }),
      ).rejects.toThrow("Connect to save");
      expect(posts()).toHaveLength(0);
      expect(await db.outbox.count()).toBe(0);

      await act(async () => {
        expect(
          await result.current.raise.mutateAsync({
            clientId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            kind: "request",
            catalogueItemId: SERVICE_CATALOGUE_ITEM.rvIt,
            anonymous: false,
            subject: "Offline request",
            body: "Charger cable missing.",
            namedPersonIds: [],
            attachmentFileIds: [],
          }),
        ).toMatchObject({ queued: true });
      });
      expect(posts()).toHaveLength(0);
      expect(await db.outbox.count()).toBe(1);

      reachable.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await waitFor(() => {
        expect(result.current.requests.data?.total).toBe(2);
      }, T);
      expect(posts()).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });

  it("runs online-only write mutations and refreshes caches", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        requests: useServiceRequests(),
        detail: useServiceRequest(SERVICE_REQUEST.nbLabNoise),
        events: useServiceRequestEvents(SERVICE_REQUEST.nbLabNoise),
        suggestions: useServiceDeskAiSuggestions(SERVICE_REQUEST.nbLabNoise),
        comment: useCommentServiceRequest(),
        assign: useAssignServiceRequest(),
        status: useSetServiceRequestStatus(),
        decide: useDecideServiceAiSuggestion(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() => expect(result.current.detail.data?.status).toBe("open"), T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    try {
      reachable.mockReturnValue(false);
      await expect(
        result.current.comment.mutateAsync({
          serviceRequestId: SERVICE_REQUEST.nbLabNoise,
          input: { text: "Offline", visibility: "requester" },
        }),
      ).rejects.toThrow("Connect to save");
      reachable.mockReturnValue(true);

      await act(async () => {
        await result.current.comment.mutateAsync({
          serviceRequestId: SERVICE_REQUEST.nbLabNoise,
          input: { text: "Looking into this.", visibility: "requester" },
        });
        await result.current.assign.mutateAsync({
          serviceRequestId: SERVICE_REQUEST.nbLabNoise,
          input: { staffProfileId: staffId(TENANT.northbridge, PERSON.nbElena) },
        });
        await result.current.status.mutateAsync({
          serviceRequestId: SERVICE_REQUEST.nbLabNoise,
          input: { toStatus: "in_progress", note: "Started check." },
        });
        await result.current.decide.mutateAsync({
          suggestionId: SERVICE_DESK_AI_SUGGESTION.nbLabNoiseTriage,
          input: { decision: "accepted", editedText: null },
        });
      });

      await waitFor(() => {
        expect(result.current.detail.data?.status).toBe("in_progress");
        expect(result.current.detail.data?.firstRespondedAt).not.toBeNull();
        expect(result.current.detail.data?.assignedToStaffProfileId).toBe(
          staffId(TENANT.northbridge, PERSON.nbElena),
        );
        expect(result.current.events.data?.total).toBe(3);
        expect(result.current.suggestions.data?.items[0]?.decision).toBe("accepted");
        expect(result.current.requests.data?.items).toContainEqual(
          expect.objectContaining({ id: SERVICE_REQUEST.nbLabNoise, status: "in_progress" }),
        );
      }, T);
    } finally {
      reachable.mockRestore();
    }
  });
});
