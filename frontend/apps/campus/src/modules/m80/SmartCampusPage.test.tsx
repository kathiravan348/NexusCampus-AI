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
  renderApp("/smart-campus", { as: persona(tenant, role), modules: MODULES });
const watch = () => {
  const requests = vi.spyOn(globalThis, "fetch");
  return () => requests.mock.calls.map(([r]) => (r instanceof Request ? r.url : String(r)));
};
function giveTeacher(...codes: string[]) {
  const role = mockDb.roles.find((row) => row.id === roleId(TENANT.riverside, "teacher"))!;
  role.permissions = [...role.permissions.filter((code) => !code.startsWith("m80.")), ...codes];
}

afterEach(() => {
  resetMockDb();
  vi.restoreAllMocks();
});

describe("Smart campus (M80)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M80")?.load();
  }, 20_000);

  it("shows each device with its newest readings and certificate", async () => {
    show();
    const devices = await list("Devices");
    const cardOf = (name: string) => within(devices.getByRole("heading", { name }).closest("li")!);
    const room = cardOf("Classroom air sensor");
    expect(await room.findByText("Carbon dioxide: 1,180 ppm", {}, T)).toBeVisible();
    expect(room.queryByText(/640/)).not.toBeInTheDocument();
    expect(await room.findByText(/^Certificate valid until/, {}, T)).toBeVisible();
    expect(cardOf("Hall occupancy counter").getByText("Faulty")).toBeVisible();
    expect(cardOf("Cold store sensor").getByText(/^Certificate withdrawn/)).toBeVisible();
    expect(document.body).not.toHaveTextContent(/demo-sensor|demo_iot|1{64}|Library door reader/);
  });

  it("shows door events without saying who, and with no way to look for a person", async () => {
    show();
    await open("Door events");
    const events = await list("Door events");
    expect(events.getByText("A learner, going out")).toBeVisible();
    expect(events.getByText("Not allowed here.")).toBeVisible();
    expect(events.getByText("Not sent by the campus server yet.")).toBeVisible();
    for (const { subjectId } of mockDb.iotAccessEvents) {
      if (subjectId !== null) expect(document.body.innerHTML).not.toContain(subjectId);
    }
    expect(within(screen.getByRole("main")).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(screen.getByRole("main")).queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("shows energy ideas with their reasons and says that nothing changes by itself", async () => {
    show();
    await open("Energy ideas");
    const ideas = await list("Energy ideas");
    expect(ideas.getByText("Waiting for a decision")).toBeVisible();
    expect(ideas.getByText(/^The timetable shows no hall booking/)).toBeVisible();
    expect(await ideas.findAllByText("Main electricity meter", {}, T)).toHaveLength(3);
    expect(screen.getByText(/AI suggests/)).toBeVisible();
    expect(ideas.queryByRole("button")).not.toBeInTheDocument();
  });

  it("asks a device reader for devices and readings only", async () => {
    giveTeacher("m80.devices.read");
    const urls = watch();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByText("Carbon dioxide: 1,180 ppm", {}, T)).toBeVisible();
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(urls().some((url) => /identities|access-events|suggestions/.test(url))).toBe(false);
  });

  it("asks for no readings for someone who only sees door events", async () => {
    giveTeacher("m80.access.read");
    const urls = watch();
    show(TENANT.riverside, "teacher");
    await list("Devices");
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(urls().some((url) => /identities|iot-readings|suggestions/.test(url))).toBe(false);
  });

  it("refuses a teacher without any of the rights", async () => {
    giveTeacher();
    show(TENANT.riverside, "teacher");
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });

  it("offers a retry when the devices cannot be loaded", async () => {
    server.use(http.get("*/api/v1/iot-devices", () => new HttpResponse(null, { status: 500 })));
    show();
    expect(await screen.findByRole("button", { name: /try again|retry/i }, T)).toBeVisible();
  });
});
