import { DEMO_PERSONAS, mockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { useMe, useStaffProfileNames } from "../index";
import { ADMIN, freshDb, server, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

const PARENT = DEMO_PERSONAS.find((row) => row.roleId.endsWith("-guardian"))!;

function names(ids: readonly string[]) {
  const urls: string[] = [];
  server.events.on("request:start", ({ request }) => {
    if (request.url.includes("/staff-names")) urls.push(request.url);
  });
  const view = renderHook(
    () => {
      const nameOf = useStaffProfileNames();
      return { me: useMe().data, names: ids.map(nameOf) };
    },
    { wrapper: wrapper({ db: freshDb() }) },
  );
  return { ...view, urls };
}

describe("names of colleagues (NEX-916)", () => {
  afterEach(() => server.events.removeAllListeners());

  const staff = () =>
    mockDb.roleProfiles
      .filter((r) => r.kind === "staff" && r.tenantId === ADMIN.tenantId)
      .slice(0, 3);

  it("asks for all the names of a screen together, once", async () => {
    signInAs(ADMIN);
    const rows = staff();
    const { result, rerender, urls } = names(rows.map((row) => row.id));
    const expected = rows.map((r) => mockDb.people.find((p) => p.id === r.personId)!.legalName);
    await waitFor(() => expect(result.current.names).toEqual(expected));
    rerender();
    expect(urls).toHaveLength(1);
  });

  it("asks nothing for a family", async () => {
    signInAs(PARENT);
    const { result, urls } = names(staff().map((row) => row.id));
    await waitFor(() => expect(result.current.me).toBeDefined());
    await new Promise((done) => setTimeout(done, 20));
    expect(result.current.names.every((name) => name === undefined)).toBe(true);
    expect(urls).toHaveLength(0);
  });
});
