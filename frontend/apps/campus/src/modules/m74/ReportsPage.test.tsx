import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/reports";
const T = { timeout: 5000 } as const;
const open = async (name: string) =>
  fireEvent.mouseDown(await screen.findByRole("tab", { name }, T));
const list = async (name: string) => within(await screen.findByRole("list", { name }, T));

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("ReportsPage (M74)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M74")?.load();
  }, 20_000);

  it("shows an admin the shared report in plain words, not another person's private one", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    const reports = await list("Reports");
    expect(reports.getByRole("heading", { name: "Collections by fee head" })).toBeVisible();
    expect(reports.getByText("Shared with your role")).toBeVisible();
    expect(reports.getByText("Fee head · Currency · Amount collected")).toBeVisible();
    expect(reports.getByText("Date is on or after 1 Dec 2026")).toBeVisible();
    expect(reports.getByText("Sum of Amount collected")).toBeVisible();
    expect(reports.queryByText("Daily attendance totals")).not.toBeInTheDocument();
    expect(reports.queryByText("Includes personal data")).not.toBeInTheDocument();
  });

  it("marks a report that uses a personal field", async () => {
    const fees = mockDb.reportDefinitions.find(
      (row) => row.tenantId === TENANT.riverside && row.visibility === "shared",
    )!;
    Object.assign(fees, {
      datasetCode: "attendance_daily",
      columns: ["learnerDisplayName"],
      groupBy: [],
      filters: [],
      aggregates: [],
      sort: [],
    });
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect((await list("Reports")).getByText("Includes personal data")).toBeVisible();
  });

  it("shows schedules in their own time zone and AI drafts with their label", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await open("Schedules");
    const schedules = await list("Schedules");
    expect(schedules.getByText("Every Monday at 09:00")).toBeVisible();
    expect(schedules.getByText("Time zone: Europe/London")).toBeVisible();
    expect(schedules.getByText("Staff who receive it: 2")).toBeVisible();

    await open("AI drafts");
    const drafts = await list("AI drafts");
    expect(drafts.getAllByText("AI suggestion — a person decides")).toHaveLength(3);
    expect(drafts.getByText("Not decided")).toBeVisible();
    expect(
      drafts.getByRole("heading", { name: "Show daily attendance totals for December." }),
    ).toBeVisible();
  });

  it("shows a teacher only their own data, and never asks for schedules or drafts", async () => {
    const requests = vi.spyOn(globalThis, "fetch");
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    const reports = await list("Reports");
    expect(reports.getByRole("heading", { name: "Daily attendance totals" })).toBeVisible();
    expect(reports.getByText("Private")).toBeVisible();
    expect(reports.queryByText("Collections by fee head")).not.toBeInTheDocument();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Reports",
      "Dashboards",
      "My runs",
    ]);

    await open("Dashboards");
    const dashboards = await list("Dashboards");
    expect(await dashboards.findByText("Daily attendance totals", {}, T)).toBeVisible();
    expect(dashboards.getByText("Line chart")).toBeVisible();
    expect(dashboards.queryByText("Bar chart")).not.toBeInTheDocument();
    expect(dashboards.getByText(/https:\/\/riverside\.example/)).toBeVisible();

    await open("My runs");
    expect((await list("My runs")).getByText("Rows: 15")).toBeVisible();
    const urls = requests.mock.calls.map(([request]) =>
      request instanceof Request ? request.url : String(request),
    );
    expect(urls.some((url) => url.includes("/report-definitions"))).toBe(true);
    expect(urls.some((url) => /report-(schedules|drafts)/.test(url))).toBe(false);
  });

  it("explains a failed run", async () => {
    mockDb.roles = mockDb.roles.map((role) => ({
      ...role,
      permissions: [...role.permissions, "m18.fees.read", "m74.reports.export"],
    }));
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    await open("My runs");
    const runs = await list("My runs");
    expect(runs.getByText("Failed")).toBeVisible();
    expect(runs.getByText("The file could not be made. Nothing was exported.")).toBeVisible();
    expect(runs.queryByText(/EXPORT_FAILED/)).not.toBeInTheDocument();
  });

  it("refuses a guardian and offers a retry when loading fails", async () => {
    const { unmount } = renderApp(route, {
      as: persona(TENANT.riverside, "guardian"),
      modules: MODULES,
    });
    expect(await screen.findByRole("heading", { name: /no access/i }, T)).toBeVisible();
    unmount();
    server.use(
      http.get("*/api/v1/report-definitions", () => new HttpResponse(null, { status: 500 })),
    );
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
