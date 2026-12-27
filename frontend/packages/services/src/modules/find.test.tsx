import { mockDb, LEARNER } from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useNamesOfLearners, useLearnerPage, usePeopleByIds, useServices } from "../index";
import { shouldPersistQuery } from "../query";
import { ADMIN, freshDb, server, signInAs, startMockServer, wrapper } from "../test-utils";
import { useQueryClient } from "@tanstack/react-query";

startMockServer();

function watchRequests() {
  const seen: { method: string; url: string }[] = [];
  const note = ({ request }: { request: Request }) => {
    seen.push({ method: request.method, url: request.url });
  };
  server.events.on("request:start", note);
  return seen;
}

describe("finding learners and people (NEX-891)", () => {
  afterEach(() => server.events.removeAllListeners());

  it("sends typed words in a body, never in an address, and does not store them", async () => {
    signInAs(ADMIN);
    const seen = watchRequests();
    const learner = mockDb.learners.find((row) => row.id === LEARNER.lsKavya)!;
    const word = mockDb.people.find((row) => row.id === learner.personId)!.legalName.split(" ")[0]!;
    const { result } = renderHook(
      () => ({ page: useLearnerPage({ search: word }), client: useQueryClient() }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() =>
      expect(result.current.page.data?.items.map((row) => row.id)).toContain(LEARNER.lsKavya),
    );
    expect(seen.map((row) => row.method)).toContain("POST");
    expect(seen.some((row) => row.url.includes(word))).toBe(false);
    const stored = result.current.client.getQueryCache().getAll().filter(shouldPersistQuery);
    expect(JSON.stringify(stored.map((query) => query.queryKey))).not.toContain(word);
  });

  it("asks only for the ids on the screen, once, and in parts of 100", async () => {
    signInAs(ADMIN);
    const seen = watchRequests();
    const base = mockDb.people.find((row) => row.tenantId === ADMIN.tenantId)!;
    const ids = Array.from({ length: 150 }, (_, n) => `per-part-${n}`);
    mockDb.people = [...mockDb.people, ...ids.map((id) => ({ ...base, id }))];
    const { result } = renderHook(() => usePeopleByIds([...ids, ...ids, null, ""]), {
      wrapper: wrapper({ db: freshDb() }),
    });
    await waitFor(() => expect(result.current.byId.size).toBe(150));
    expect(seen).toHaveLength(2);
  });

  it("asks for nothing without ids and is then not loading", () => {
    signInAs(ADMIN);
    const seen = watchRequests();
    const { result } = renderHook(() => useNamesOfLearners([]), {
      wrapper: wrapper({ db: freshDb() }),
    });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.names.size).toBe(0);
    expect(seen).toHaveLength(0);
  });

  it("names learners by the id of their profile", async () => {
    signInAs(ADMIN);
    const learner = mockDb.learners.find((row) => row.id === LEARNER.lsKavya)!;
    const person = mockDb.people.find((row) => row.id === learner.personId)!;
    const { result } = renderHook(
      () => useNamesOfLearners([learner.roleProfileId], true, "roleProfileIds"),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(() =>
      expect(result.current.names.get(learner.roleProfileId)).toBe(
        person.preferredName ?? person.legalName,
      ),
    );
    expect([...result.current.learners.keys()]).toEqual([learner.id]);
  });

  it("names learners and keeps the last page while the next one loads", async () => {
    signInAs(ADMIN);
    const { result, rerender } = renderHook(
      ({ page }: { page: number }) => {
        useServices();
        const list = useLearnerPage({ sort: "name", page, pageSize: 1 });
        return { list, names: useNamesOfLearners(list.data?.items.map((row) => row.id) ?? []) };
      },
      { wrapper: wrapper({ db: freshDb() }), initialProps: { page: 1 } },
    );
    await waitFor(() => expect(result.current.names.names.size).toBe(1));
    const first = result.current.list.data!.items[0]!.id;
    act(() => rerender({ page: 2 }));
    expect(result.current.list.data!.items[0]!.id).toBe(first);
    await waitFor(() => expect(result.current.list.data!.items[0]!.id).not.toBe(first));
  });
});
