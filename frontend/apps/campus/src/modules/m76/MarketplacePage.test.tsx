import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const list = async (name: string) => within(await screen.findByRole("list", { name }, T));
const openInstalls = async () =>
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Added here" }, T));
const show = (tenant: string = TENANT.riverside, role: "admin" | "teacher" = "admin") =>
  renderApp("/marketplace", { as: persona(tenant, role), modules: MODULES });
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m76.")), ...codes];
}

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("Marketplace (M76)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M76")?.load();
  }, 20_000);

  it("shows reviewed extensions with every right they ask for and why", async () => {
    show();
    const catalogue = await list("Browse");
    const widgets = within(
      catalogue.getByRole("heading", { name: "Demo Timetable Widgets" }).closest("li")!,
    );
    expect(widgets.getByText(/Version 1\.0\.0/)).toBeVisible();
    expect(widgets.getByText(/Use institution settings in the layout/)).toBeVisible();
    expect(catalogue.getByText(/Languages: Marathi/)).toBeVisible();
    expect(catalogue.getAllByText("Asks for no rights.")).toHaveLength(2);
    expect(document.body).not.toHaveTextContent(/1\.1\.0|Demo Notice Layouts|fil-m76|AAAA|aaaa/);
  });

  it("shows this institution's installs with what was allowed and the review", async () => {
    show();
    await openInstalls();
    const installs = await list("Added here");
    expect(installs.getAllByRole("heading", { level: 3 })).toHaveLength(2);
    const widgets = within(
      installs.getByRole("heading", { name: "Demo Timetable Widgets 1.0.0" }).closest("li")!,
    );
    expect(widgets.getByText("Installed")).toBeVisible();
    expect(widgets.getByText("Review passed")).toBeVisible();
    expect(widgets.getAllByText("Passed")).toHaveLength(4);
    expect(installs.getByText("Waiting for approval")).toBeVisible();
    expect(installs.queryByRole("button")).not.toBeInTheDocument();
  });

  it("warns about a withdrawn extension that did not pass its review", async () => {
    show(TENANT.apex);
    await openInstalls();
    const installs = await list("Added here");
    expect(installs.getByText("No longer offered")).toBeVisible();
    expect(installs.getByText("Changes needed")).toBeVisible();
    expect(installs.getByText("Not passed")).toBeVisible();
    expect(
      installs.getByText("The requested version has outstanding review changes."),
    ).toBeVisible();
  });

  it("shows a reader the catalogue only, and asks for no installs or reviews", async () => {
    giveTeacher("m76.marketplace.read");
    const requests = vi.spyOn(globalThis, "fetch");
    show(TENANT.riverside, "teacher");
    await list("Browse");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    const urls = requests.mock.calls.map(([r]) => (r instanceof Request ? r.url : String(r)));
    expect(urls.some((url) => /extension-installs|extension-reviews/.test(url))).toBe(false);
  });

  it("refuses a teacher without any of the rights", async () => {
    giveTeacher();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });

  it("offers a retry when the catalogue cannot be loaded", async () => {
    server.use(
      http.get("*/api/v1/marketplace-extensions", () => new HttpResponse(null, { status: 500 })),
    );
    show();
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
