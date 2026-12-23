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
  renderApp("/edge-nodes", { as: persona(tenant, role), modules: MODULES });
const watch = () => {
  const requests = vi.spyOn(globalThis, "fetch");
  return () => requests.mock.calls.map(([r]) => (r instanceof Request ? r.url : String(r)));
};
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m79.")), ...codes];
}

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("Edge node console (M79)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M79")?.load();
  }, 20_000);

  it("shows each campus server, what it serves offline and what is waiting", async () => {
    show();
    const nodes = await list("Campus servers");
    const cardOf = (name: string) => within(nodes.getByRole("heading", { name }).closest("li")!);
    const south = cardOf("South campus node");
    expect(south.getByText("Not reachable")).toBeVisible();
    expect(await south.findByText(/^5 changes are waiting/, {}, T)).toBeVisible();
    const north = cardOf("North campus node");
    expect(north.getByText("Working")).toBeVisible();
    expect(await north.findByText("Up to date", {}, T)).toBeVisible();
    expect(north.getByText(/340 records/)).toBeVisible();
    expect(north.queryByText(/M60|M56|M85/)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Main campus node");
  });

  it("explains known problems and never prints an unknown one", async () => {
    mockDb.edgeHealth
      .find((row) => row.issueKeys.length > 0)!
      .issueKeys.push("m79.health.issue.unknownThing");
    show(TENANT.northbridge);
    expect(await screen.findByText("The disk is almost full.", {}, T)).toBeVisible();
    expect(screen.getByText("There is a problem we have no text for yet.")).toBeVisible();
    expect(document.body).not.toHaveTextContent("unknownThing");
  });

  it("shows joining requests with the end of the code only; one that ran out cannot be decided", async () => {
    const waits = mockDb.edgeEnrolments.find((row) => row.codeHint === "L8PD")!;
    const now = Date.now();
    Object.assign(waits, {
      createdAt: new Date(now - 25 * 3_600_000).toISOString(),
      expiresAt: new Date(now - 3_600_000).toISOString(),
    });
    show(TENANT.littleSteps);
    await open("Joining requests");
    const requests = await list("Joining requests");
    expect(requests.queryByText("Waiting for approval")).not.toBeInTheDocument();
    expect(requests.getByText("Code ends in L8PD")).toBeVisible();
    expect(requests.getByText("The node was not in its agreed place.")).toBeVisible();
    expect(requests.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows sync conflicts and says when a safety record is protected", async () => {
    show();
    await open("Sync conflicts");
    const conflicts = await list("Sync conflicts");
    expect(conflicts.getAllByText("Needs a decision")).toHaveLength(2);
    expect(conflicts.getAllByText(/safety record/i)).toHaveLength(2);
    expect(conflicts.getByText("The central record was kept.")).toBeVisible();
    expect(document.body).not.toHaveTextContent(/gate\.record|wallet\.debit/);
  });

  it("shows a reader the servers and their health only", async () => {
    giveTeacher("m79.edge.read");
    const urls = watch();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByText("Up to date", {}, T)).toBeVisible();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(urls().some((url) => /edge-enrolments|edge-sync-conflicts/.test(url))).toBe(false);
  });

  it("asks for no health or requests for someone who only settles conflicts", async () => {
    giveTeacher("m79.conflicts.resolve");
    const urls = watch();
    show(TENANT.riverside, "teacher");
    await list("Campus servers");
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(urls().some((url) => /edge-node-health|edge-enrolments/.test(url))).toBe(false);
  });

  it("refuses a teacher without any of the rights", async () => {
    giveTeacher();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });

  it("offers a retry when the servers cannot be loaded", async () => {
    server.use(http.get("*/api/v1/edge-nodes", () => new HttpResponse(null, { status: 500 })));
    show();
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
