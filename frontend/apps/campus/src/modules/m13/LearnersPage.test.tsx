import { TENANT, USER, mockDb } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { LOCALE_STORAGE_KEY } from "../../app/TenantRuntime";
import { persona, renderApp } from "../../test/renderApp";

function openLearners(role: "admin" | "teacher" | "guardian" | "learner" = "admin") {
  return renderApp("/learners", {
    as: persona(TENANT.riverside, role),
    modules: MODULES,
  });
}

describe("LearnersPage (M13)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  });

  it("lists tenant learners for an admin, searches, and opens a profile", async () => {
    openLearners("admin");

    expect(await screen.findByRole("heading", { level: 1, name: "Learners" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toBeInTheDocument();
    expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);

    const list = await screen.findByRole("list", { name: "Learners" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(within(list).getByText("Oliver Bennett")).toBeInTheDocument();
    expect(within(list).getByText("RV-2026-0001")).toBeInTheDocument();
    expect(within(list).getByText("Ella Price")).toBeInTheDocument();

    const search = screen.getByRole("searchbox", { name: "Search learners" });
    const only = async (name: string) => {
      await waitFor(() =>
        expect(
          within(screen.getByRole("list", { name: "Learners" })).getAllByRole("listitem"),
        ).toHaveLength(1),
      );
      expect(await screen.findByText(name)).toBeInTheDocument();
    };
    fireEvent.change(search, { target: { value: "0002" } });
    await only("Mia Bennett");
    fireEvent.change(search, { target: { value: "price ella" } });
    await only("Ella Price");
    fireEvent.change(search, { target: { value: "no-match-xyz" } });
    expect(await screen.findByText("No learners match")).toBeInTheDocument();

    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(await screen.findByText("Ella Price"));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Ella Price" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to learners" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Learners" })).toBeInTheDocument();
  });

  it("loads one page of a large institution and turns, filters and orders it on the server", async () => {
    const base = mockDb.learners.find((row) => row.tenantId === TENANT.riverside)!;
    const person = mockDb.people.find((row) => row.id === base.personId)!;
    for (let n = 100; n < 220; n++) {
      mockDb.people.push({
        ...person,
        id: `per-x${n}`,
        legalName: `Zed ${n}`,
        preferredName: null,
      });
      mockDb.learners.push({
        ...base,
        id: `lrn-x${n}`,
        personId: `per-x${n}`,
        learnerNumber: `X-${n}`,
        status: n < 103 ? "on_leave" : "enrolled",
      });
    }
    const asked: string[] = [];
    server.events.on("request:start", ({ request }) => asked.push(request.url));
    openLearners("admin");

    const items = () =>
      within(screen.getByRole("list", { name: "Learners" })).getAllByRole("listitem");
    expect(await screen.findByText("Showing 1–25 of 124")).toBeInTheDocument();
    expect(items()).toHaveLength(25);
    fireEvent.click(screen.getByRole("button", { name: "Last page" }));
    expect(await screen.findByText("Zed 219")).toBeInTheDocument();
    expect(items()).toHaveLength(24);

    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), {
      target: { value: "on_leave" },
    });
    await waitFor(() => expect(items()).toHaveLength(3));
    expect(asked.filter((url) => /pageSize=200/.test(url) && /people|learners/.test(url))).toEqual(
      [],
    );
    server.events.removeAllListeners();
  });

  it("shows learner numbers only when people are absent from the directory", async () => {
    server.use(
      http.get("*/api/v1/people", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 100, hasMore: false }),
      ),
    );
    openLearners("admin");

    const list = await screen.findByRole("list", { name: "Learners" });
    expect(within(list).getByText("RV-2026-0001")).toBeInTheDocument();
    expect(within(list).queryByText("Oliver Bennett")).not.toBeInTheDocument();
  });

  it("scopes a guardian to their own children only", async () => {
    openLearners("guardian");

    const list = await screen.findByRole("list", { name: "Learners" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("Oliver Bennett")).toBeInTheDocument();
    expect(within(list).getByText("Mia Bennett")).toBeInTheDocument();
    expect(within(list).queryByText("Leo Shah")).not.toBeInTheDocument();
    expect(within(list).queryByText("Ella Price")).not.toBeInTheDocument();
  });

  it("shows the no-access message when the server refuses with 403", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== USER.rvHelen);
    openLearners("admin");

    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });

  it("keeps cached learners with last synced while offline and supports pseudo-locale", async () => {
    const onlineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    openLearners("admin");

    expect(await screen.findByText("Oliver Bennett")).toBeInTheDocument();
    expect(screen.getByTestId("last-synced")).toHaveTextContent(/^Last synced /);

    onlineSpy.mockReturnValue(false);
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });

    expect(screen.getByText("Oliver Bennett")).toBeInTheDocument();
    expect(screen.getByTestId("last-synced")).toHaveTextContent(/^Last synced /);
  });

  it("renders cleanly in pseudo-locale (en-XA)", async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify({ [TENANT.riverside]: "en-XA" }));
    openLearners("admin");

    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading.textContent).toMatch(/^⟦.*⟧$/);
    expect(await screen.findByText("Oliver Bennett")).toBeInTheDocument();
  });
});
