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
  renderApp("/integrations", { as: persona(tenant, role), modules: MODULES });
const watch = () => {
  const requests = vi.spyOn(globalThis, "fetch");
  return () =>
    requests.mock.calls.map(([request]) =>
      request instanceof Request ? request.url : String(request),
    );
};
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m75.")), ...codes];
}

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("Integrations hub (M75)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M75")?.load();
  }, 20_000);

  it("shows connections with their syncs, plain reasons and matched fields", async () => {
    show();
    const connections = await list("Connections");
    const roster = within(connections.getByRole("heading", { name: "Demo SIS" }).closest("li")!);
    expect(roster.getByText("Connected")).toBeVisible();
    expect(roster.getByText("10 added, 25 changed, 5 skipped, 0 failed")).toBeVisible();
    expect(roster.getByText("The fields do not match. Check the matched fields.")).toBeVisible();
    expect(roster.getByText("givenName")).toBeVisible();
    const lti = within(connections.getByRole("heading", { name: "Demo Learning" }).closest("li")!);
    expect(lti.getByText("The sign-in to this service has expired.")).toBeVisible();
    expect(document.body).not.toHaveTextContent(/token_expired|mapping_invalid|Demo Payments/);
  });

  it("gives an unknown error code a general reason and never prints the code", async () => {
    mockDb.integrationConnections.find((row) => row.status === "error")!.lastErrorCode =
      "constructor";
    show();
    await list("Connections");
    expect(screen.getByText("Something went wrong with this service.")).toBeVisible();
    expect(document.body).not.toHaveTextContent("constructor");
  });

  it("labels AI suggestions, warns when the AI is unsure and offers a decision only while it is open", async () => {
    show();
    await open("Suggested matches");
    const rows = await list("Suggested matches");
    expect(rows.getAllByText("Suggested by AI")).toHaveLength(3);
    expect(rows.getAllByText("AI is not sure")).toHaveLength(1);
    expect(rows.getByText("Waiting for a decision")).toBeVisible();
    expect(rows.getAllByRole("button")).toHaveLength(2);
  });

  it("shows what each API client may do, and only the end of its secret", async () => {
    show();
    await open("API clients");
    const clients = await list("API clients");
    expect(clients.getByText("m02.user.read")).toBeVisible();
    expect(clients.getByText(/Secret ends in aB3c/)).toBeVisible();
    expect(clients.getByText("Revoked")).toBeVisible();
    expect(clients.queryByText(/mN7o/)).not.toBeInTheDocument();
  });

  it("shows only the host of a webhook address, with its deliveries", async () => {
    mockDb.webhookSubscriptions[0]!.url = "https://hooks.riverside.example/in/secret-path?key=abc";
    show();
    await open("Webhooks");
    const webhooks = await list("Webhooks");
    expect(webhooks.getAllByRole("heading", { name: "hooks.riverside.example" })).toHaveLength(2);
    expect(webhooks.getByText("Gave up")).toBeVisible();
    expect(webhooks.getByText("The receiver answered with code 503.")).toBeVisible();
    expect(
      webhooks.getByText(/^Switched off: many events in a row could not be sent/),
    ).toBeVisible();
    expect(document.body.innerHTML).not.toMatch(/secret-path|key=abc|littlesteps/);
  });

  it("shows a reader the connections only, and asks for nothing else", async () => {
    giveTeacher("m75.integrations.read");
    const urls = watch();
    show(TENANT.riverside, "teacher");
    await list("Connections");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(urls().some((url) => /api-clients|webhook|suggestions/.test(url))).toBe(false);
  });

  it("opens for someone who may only manage webhooks", async () => {
    giveTeacher("m75.webhooks.manage");
    const urls = watch();
    show(TENANT.riverside, "teacher");
    await list("Webhooks");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(urls().some((url) => /api-clients|\/integration-/.test(url))).toBe(false);
  });

  it("refuses a teacher without any of the rights", async () => {
    giveTeacher();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });

  it("offers a retry when connections cannot be loaded", async () => {
    server.use(
      http.get("*/api/v1/integration-connections", () => new HttpResponse(null, { status: 500 })),
    );
    show();
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
