import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/operations/group";
const title = "Group & franchise";
const T = { timeout: 5000 } as const;
const open = async (name: string) =>
  fireEvent.mouseDown(await screen.findByRole("tab", { name }, T));
const cardOf = async (list: string, heading: string) => {
  const rows = await screen.findByRole("list", { name: list }, T);
  return within(within(rows).getByRole("heading", { name: heading }).closest("li")!);
};
const only = (...codes: string[]) => {
  mockDb.roles = mockDb.roles.map((role) => ({
    ...role,
    permissions: [...role.permissions.filter((code) => !code.startsWith("m73.")), ...codes],
  }));
};

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("GroupConsolePage (M73)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M73")?.load();
  }, 20_000);

  it("shows figures per campus and says why a small cell is hidden", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    const attendance = await cardOf("Figures", "Attendance");
    expect(attendance.getAllByText("96%")).toHaveLength(2);
    expect(attendance.getByText("94.5%")).toBeVisible();
    const fees = await cardOf("Figures", "Fees outstanding");
    expect(fees.getByText("£1,200.00")).toBeVisible();
    const admissions = await cardOf("Figures", "Enquiries that became admissions");
    expect(admissions.getAllByText("Hidden: fewer than 5 people")).toHaveLength(2);
    expect(
      (await cardOf("Figures", "Learners per staff member")).getAllByText("10 to 1"),
    ).toHaveLength(4);
    expect(await screen.findByText("No comparisons yet.", {}, T)).toBeVisible();
  });

  it("shows who uses each shared item and which settings differ", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await open("Shared catalogue");
    const grading = await cardOf("Shared catalogue", "Standard grading scheme");
    expect(grading.getByText(/keeps its own copy of version 1/)).toBeVisible();
    const content = await cardOf("Shared catalogue", "Science practice resources");
    expect(content.getByText("No institution uses this yet.")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "Kind" }), {
      target: { value: "curriculum" },
    });
    const draft = await screen.findByRole("heading", { name: "Shared mathematics curriculum" }, T);
    expect(within(draft.closest("li")!).getByText("Draft")).toBeVisible();

    await open("Group settings");
    const late = await cardOf("Group settings", "Minutes before a learner is late");
    expect(late.getByText("Locked by the group")).toBeVisible();
    const reminder = await cardOf("Group settings", "Days between fee reminders");
    expect(reminder.getByText("Group value: 7")).toBeVisible();
    const language = await cardOf("Group settings", "Main language");
    expect(language.getByText("Group value: British English")).toBeVisible();
    expect(reminder.getByText(/uses its own value: 5/)).toBeVisible();
  });

  it("shows royalties and marks a corrected statement", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await open("Franchise");
    const list = await screen.findByRole("list", { name: "Agreements" }, T);
    expect(within(list).getByText("3.5% of fees collected")).toBeVisible();
    expect(within(list).getByText("£250.00 each month")).toBeVisible();
    const replaced = within(within(list).getByText("Replaced by a correction").closest("li")!);
    expect(replaced.getByText("Royalty: £213.50")).toBeVisible();
    const correction = within(within(list).getByText("Correction").closest("li")!);
    expect(correction.getByText("Royalty: £211.75")).toBeVisible();
    expect(within(list).queryByText(/pay_demo/)).not.toBeInTheDocument();
  });

  it("neither shows nor requests franchise money without its right", async () => {
    only("m73.group.read");
    const requests = vi.spyOn(globalThis, "fetch");
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await cardOf("Figures", "Attendance");
    expect(screen.queryByRole("tab", { name: "Franchise" })).not.toBeInTheDocument();
    const urls = requests.mock.calls.map(([request]) =>
      request instanceof Request ? request.url : String(request),
    );
    expect(urls.some((url) => url.includes("/group-kpis"))).toBe(true);
    expect(urls.some((url) => /franchise|royalty/.test(url))).toBe(false);
  });

  it("opens only the Franchise tab for someone with only that right", async () => {
    only("m73.franchise.manage");
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("list", { name: "Agreements" }, T)).toBeVisible();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("refuses a teacher and hides the entry where the plan has no M73", async () => {
    const { unmount } = renderApp(route, {
      as: persona(TENANT.riverside, "teacher"),
      modules: MODULES,
    });
    expect(await screen.findByRole("heading", { name: /no access/i }, T)).toBeVisible();
    unmount();
    renderApp("/", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect((await screen.findAllByRole("link", { name: /Alumni/ }, T)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: new RegExp(title) })).not.toBeInTheDocument();
  });

  it("offers a retry when the figures fail to load", async () => {
    server.use(http.get("*/api/v1/group-kpis", () => new HttpResponse(null, { status: 500 })));
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
