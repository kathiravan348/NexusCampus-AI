import { mockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { useLibraryCopiesByIds } from "../index";
import { ADMIN, freshDb, server, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("rows named by another list (NEX-922)", () => {
  afterEach(() => server.events.removeAllListeners());

  it("asks once for the named rows only, and for nothing without a name", async () => {
    signInAs(ADMIN);
    const base = mockDb.libraryCopies[0]!;
    const copies = ["a", "b", "c"].map((id) => ({
      ...base,
      id: `copy-${id}`,
      tenantId: ADMIN.tenantId,
    }));
    mockDb.libraryCopies.push(...copies);
    const urls: string[] = [];
    server.events.on("request:start", ({ request }) => {
      if (request.url.includes("/library-copies")) urls.push(request.url);
    });
    const { result, rerender } = renderHook(
      ({ ids }: { ids: readonly string[] }) => useLibraryCopiesByIds(ids),
      { wrapper: wrapper({ db: freshDb() }), initialProps: { ids: [] as readonly string[] } },
    );
    expect(urls).toEqual([]);
    rerender({ ids: ["copy-b", "copy-a", "copy-b"] });
    await waitFor(() => expect([...result.current.keys()].sort()).toEqual(["copy-a", "copy-b"]));
    expect(urls).toHaveLength(1);
  });
});
