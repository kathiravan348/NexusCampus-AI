import { IotDeviceIdentitySchema, IotDeviceSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { EDGE_NODE } from "../fixtures/ids-stage7-edge";
import { IOT_DEVICE, IOT_EVENT, IOT_SUGGESTION } from "../fixtures/ids-stage7-iot";
import { server } from "../node";

const call = (method: string, path: string, body: unknown = {}) =>
  fetch(`http://localhost/api/v1/iot-${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
const post = async (path: string, body?: unknown) => (await call("POST", path, body)).status;
const sensor = {
  name: "Library air sensor",
  kind: "environment_sensor",
  externalId: "demo-sensor-9",
  edgeNodeId: null,
  utility: null,
};
const reader = { ...sensor, kind: "access_reader", edgeNodeId: EDGE_NODE.rvNorth };
const add = async (values: object = {}) => {
  const answer = await call("POST", "devices", { ...sensor, ...values });
  expect(answer.status).toBe(201);
  return IotDeviceSchema.parse(await answer.json());
};
const rename = async (id: string) =>
  (await call("PATCH", `devices/${id}`, { name: "Reading room" })).status;
const remove = async (id: string) => (await call("DELETE", `devices/${id}`)).status;
const certify = (id: string) => post(`devices/${id}/certificate`);
const withdraw = (id: string) => post(`devices/${id}/certificate/withdraw`);
const retire = (id: string) => post(`devices/${id}/retire`);
const decide = (id: string, decision = "accepted") =>
  post(`energy-suggestions/${id}/decision`, { decision });
const device = (id: string) => mockDb.iotDevices.find((row) => row.id === id)!;
const live = (id: string) =>
  mockDb.iotIdentities.filter((row) => row.deviceId === id && row.revokedAt === null);
const drop = (code: string) => {
  for (const role of mockDb.roles) {
    role.permissions = role.permissions.filter((held) => held !== code);
  }
};

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M80 adding a device", () => {
  it("takes a serial number once and gives provider and state itself", async () => {
    const row = await add();
    expect(row).toMatchObject({ status: "pending", providerKey: "demo_iot", installedAt: null });
    expect(await post("devices", sensor)).toBe(409);
    expect(await post("devices", { ...sensor, externalId: "x", status: "active" })).toBe(422);
  });

  it("needs a campus server in use for a door reader, and only for one", async () => {
    expect(await post("devices", { ...reader, edgeNodeId: null })).toBe(422);
    expect(await post("devices", { ...sensor, edgeNodeId: EDGE_NODE.rvNorth })).toBe(422);
    expect(await post("devices", { ...reader, edgeNodeId: EDGE_NODE.northbridge })).toBe(400);
    const node = mockDb.edgeNodes.find((row) => row.id === EDGE_NODE.rvSouth)!;
    Object.assign(node, { status: "retired", retiredAt: "2026-12-22T09:00:00Z" });
    expect(await post("devices", { ...reader, edgeNodeId: EDGE_NODE.rvSouth })).toBe(400);
    const options: unknown = await (await call("GET", "edge-nodes")).json();
    expect(options).toEqual([{ id: EDGE_NODE.rvNorth, name: "North campus node" }]);
    await add(reader);
  });

  it("makes a meter with the right unit, which goes when the device is removed", async () => {
    expect(await post("devices", { ...sensor, kind: "energy_meter" })).toBe(422);
    const { id } = await add({ kind: "energy_meter", utility: "gas" });
    expect(mockDb.iotMeters.at(-1)).toMatchObject({ deviceId: id, unit: "m3" });
    expect(await remove(id)).toBe(200);
    expect(mockDb.iotMeters.some((meter) => meter.deviceId === id)).toBe(false);
    expect(await remove(IOT_DEVICE.rvGateReader)).toBe(409);
  });
});

describe("M80 certificates", () => {
  it("start a device, and answer with dates and fingerprint only", async () => {
    const { id } = await add();
    expect(await withdraw(id)).toBe(409);
    const answer = await call("POST", `devices/${id}/certificate`);
    expect(answer.status).toBe(201);
    expect(IotDeviceIdentitySchema.parse(await answer.json()).revokedAt).toBeNull();
    expect(device(id).status).toBe("active");
    expect(device(id).installedAt).not.toBeNull();
  });

  it("are one at a time, and a withdrawn one cuts the device off", async () => {
    const id = IOT_DEVICE.rvGateReader;
    const before = live(id)[0]!.certificateFingerprint;
    expect(await certify(id)).toBe(201);
    expect(live(id)).toHaveLength(1);
    expect(live(id)[0]!.certificateFingerprint).not.toBe(before);
    expect(await withdraw(id)).toBe(200);
    expect(live(id)).toEqual([]);
    expect(await withdraw(id)).toBe(409);
    expect(await certify(id)).toBe(201);
  });

  it("go when the device retires, which is for good", async () => {
    const id = IOT_DEVICE.rvHallCounter;
    expect(await rename(id)).toBe(200);
    expect(await retire(id)).toBe(200);
    expect(live(id)).toEqual([]);
    expect([await retire(id), await certify(id), await rename(id)]).toEqual([409, 409, 409]);
    expect(await retire((await add()).id)).toBe(409);
  });
});

describe("M80 energy ideas", () => {
  it("are decided once, by a person, and change no device", async () => {
    const devices = structuredClone(mockDb.iotDevices);
    expect(await decide(IOT_SUGGESTION.pending, "pending")).toBe(422);
    expect(await decide(IOT_SUGGESTION.pending)).toBe(200);
    const row = mockDb.iotSuggestions.find(({ id }) => id === IOT_SUGGESTION.pending)!;
    expect(row.decision).toBe("accepted");
    expect(row.decidedByStaffProfileId).not.toBeNull();
    expect(await decide(IOT_SUGGESTION.pending, "dismissed")).toBe(409);
    expect(mockDb.iotDevices).toEqual(devices);
  });
});

describe("M80 access", () => {
  const manage = (id: string) =>
    Promise.all([rename(id), certify(id), withdraw(id), retire(id), remove(id)]);

  it("hides another institution's devices and ideas", async () => {
    expect(await manage(IOT_DEVICE.nbLabSensor)).toEqual(Array(5).fill(404));
    const idea = mockDb.iotSuggestions.find(({ id }) => id === IOT_SUGGESTION.pending)!;
    idea.tenantId = TENANT.northbridge;
    expect(await decide(IOT_SUGGESTION.pending)).toBe(404);
  });

  it("needs a right of its own for each duty", async () => {
    drop("m80.devices.manage");
    const own = [await post("devices", sensor), ...(await manage(IOT_DEVICE.rvGateReader))];
    expect(own).toEqual(Array(6).fill(403));
    expect((await call("GET", "edge-nodes")).status).toBe(403);
    drop("m80.energy.decide");
    expect(await decide(IOT_SUGGESTION.pending)).toBe(403);
  });

  it("has no route that changes a door event", () => {
    const routes = server
      .listHandlers()
      .map((handler) => ("info" in handler ? JSON.stringify(handler.info) : ""));
    const events = routes.filter((route) => route.includes("/iot-access-events"));
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((route) => /"method":"GET"/.test(route))).toBe(true);
    expect(mockDb.iotAccessEvents.some(({ id }) => id === IOT_EVENT.rvStaffIn)).toBe(true);
  });
});
