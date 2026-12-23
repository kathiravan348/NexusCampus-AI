import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const list = async (name: string) => within(await screen.findByRole("list", { name }, T));
const open = async (name: string) =>
  fireEvent.mouseDown(await screen.findByRole("tab", { name }, T));
const show = (tenant: string = TENANT.riverside, role: "admin" | "teacher" = "admin") =>
  renderApp("/sustainability", { as: persona(tenant, role), modules: MODULES });
const watch = () => {
  const requests = vi.spyOn(globalThis, "fetch");
  return () => requests.mock.calls.map(([r]) => (r instanceof Request ? r.url : String(r)));
};
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m81.")), ...codes];
}

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("Sustainability (M81)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M81")?.load();
  }, 20_000);

  it("shows what was used per kind, with travel only as a total of many people", async () => {
    show();
    const energy = await list("Energy");
    expect(energy.getByRole("heading", { name: "Electricity: 12,400 kWh" })).toBeVisible();
    expect(energy.getByText("Read from a meter")).toBeVisible();
    const travel = await list("Travel");
    expect(travel.getByText("Total of 184 people")).toBeVisible();
    expect((await list("Waste")).getAllByText("For one room or building only")).toHaveLength(1);
    expect(document.body).not.toHaveTextContent("48,000");
  });

  it("shows draft reports and AI texts to people who prepare reports, and warns about drafts", async () => {
    show();
    await open("Carbon reports");
    const reports = await list("Carbon reports");
    expect(
      reports.getAllByText("This report is not approved. Do not quote its numbers."),
    ).toHaveLength(1);
    expect(reports.getByText("Total: 6,780 kg CO₂e")).toBeVisible();
    expect(await reports.findAllByText("Text suggested by AI", {}, T)).toHaveLength(2);
    expect(reports.getByText(/^अक्टूबर में/).closest("[lang]")).toHaveAttribute("lang", "hi-IN");
    expect(reports.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows a reader approved reports only and asks for no AI texts", async () => {
    giveTeacher("m81.sustainability.read");
    const urls = watch();
    show(TENANT.riverside, "teacher");
    await open("Carbon reports");
    const reports = await list("Carbon reports");
    expect(reports.getByText("Approved")).toBeVisible();
    expect(reports.queryByText("Draft")).not.toBeInTheDocument();
    expect(urls().some((url) => url.includes("esg-report-drafts"))).toBe(false);
  });

  it("shows very small factors unrounded and marks the institution's own", async () => {
    show();
    await open("Emission factors");
    const factors = await list("Emission factors");
    expect(factors.getByText("Per litre: 0.0005 kg CO₂e")).toBeVisible();
    expect(factors.getAllByText("Your own")).toHaveLength(1);
  });

  it("refuses a teacher without any of the rights", async () => {
    giveTeacher();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });

  it("offers a retry when the records cannot be loaded", async () => {
    server.use(
      http.get("*/api/v1/esg-resource-records", () => new HttpResponse(null, { status: 500 })),
    );
    show();
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
