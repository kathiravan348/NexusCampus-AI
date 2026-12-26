import {
  IotDoorEventSchema,
  IotDeviceIdentitySchema,
  IotDeviceSchema,
  IotEnergyMeterSchema,
  IotEnergySuggestionSchema,
  IotReadingSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  IOT_DEVICE,
  IOT_EVENT,
  IOT_METER,
  IOT_READING,
  IOT_SUGGESTION,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const ROUTES = {
  "/iot-devices": pageSchema(IotDeviceSchema),
  "/iot-device-identities": pageSchema(IotDeviceIdentitySchema),
  "/iot-readings": pageSchema(IotReadingSchema),
  "/iot-energy-meters": pageSchema(IotEnergyMeterSchema),
  "/iot-access-events": pageSchema(IotDoorEventSchema),
  "/iot-energy-suggestions": pageSchema(IotEnergySuggestionSchema),
} as const;
type Path = keyof typeof ROUTES;
const PATHS = Object.keys(ROUTES) as Path[];
const BY_DEVICE = ["/iot-device-identities", "/iot-readings", "/iot-access-events"] as const;

const get = (path: string, userId: string = USER.rvHelen, tenantId: string = rv) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
async function ids(path: Path, query = "", userId?: string, tenantId?: string) {
  const response = await get(`${path}${query}`, userId, tenantId);
  expect(response.status, `${path}${query}`).toBe(200);
  return ROUTES[path]
    .parse(await response.json())
    .items.map((row) => ("id" in row ? row.id : row.deviceId));
}
const idsOf = (values: Readonly<Record<string, string>>, prefix: string) =>
  Object.entries(values)
    .filter(([key]) => key.startsWith(prefix))
    .map(([, id]) => id)
    .sort();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M80 read handlers", () => {
  it("lists each tenant's own rows only", async () => {
    expect((await ids("/iot-devices")).sort()).toEqual(idsOf(IOT_DEVICE, "rv"));
    expect((await ids("/iot-device-identities")).sort()).toEqual(idsOf(IOT_DEVICE, "rv"));
    expect((await ids("/iot-readings")).sort()).toEqual(Object.values(IOT_READING).sort());
    expect((await ids("/iot-energy-meters")).sort()).toEqual(Object.values(IOT_METER).sort());
    expect((await ids("/iot-access-events")).sort()).toEqual(idsOf(IOT_EVENT, "rv"));
    expect((await ids("/iot-energy-suggestions")).sort()).toEqual(
      Object.values(IOT_SUGGESTION).sort(),
    );

    const nb = [USER.nbRobert, TENANT.northbridge] as const;
    expect((await ids("/iot-devices", "", ...nb)).sort()).toEqual(idsOf(IOT_DEVICE, "nb"));
    expect(await ids("/iot-device-identities", "", ...nb)).toEqual([IOT_DEVICE.nbGateReader]);
    expect(await ids("/iot-readings", "", ...nb)).toEqual([]);
    expect(await ids("/iot-energy-meters", "", ...nb)).toEqual([]);
    expect((await ids("/iot-access-events", "", ...nb)).sort()).toEqual(idsOf(IOT_EVENT, "nb"));
    expect(await ids("/iot-energy-suggestions", "", ...nb)).toEqual([]);
  });

  it("narrows with filters, newest first", async () => {
    expect(await ids("/iot-devices", "?kind=access_reader")).toEqual([IOT_DEVICE.rvGateReader]);
    expect(await ids("/iot-devices", "?status=faulty")).toEqual([IOT_DEVICE.rvHallCounter]);
    expect(await ids("/iot-readings", `?deviceId=${IOT_DEVICE.rvElectricity}`)).toEqual([
      IOT_READING.rvElectricityThird,
      IOT_READING.rvElectricitySecond,
      IOT_READING.rvElectricityFirst,
    ]);
    expect(await ids("/iot-readings", "?metric=co2_ppm")).toEqual([
      IOT_READING.rvRoomCo2Later,
      IOT_READING.rvRoomCo2,
    ]);
    expect(await ids("/iot-access-events", "?outcome=granted")).toEqual([
      IOT_EVENT.rvLearnerOut,
      IOT_EVENT.rvVisitorIn,
      IOT_EVENT.rvStaffIn,
    ]);
    expect(await ids("/iot-energy-suggestions", "?decision=pending")).toEqual([
      IOT_SUGGESTION.pending,
    ]);
  });

  it("answers 404 for another tenant's device and 400 for an unknown value", async () => {
    for (const path of BY_DEVICE) {
      const response = await get(`${path}?deviceId=${IOT_DEVICE.nbGateReader}`);
      expect(response.status, path).toBe(404);
    }
    for (const path of [
      "/iot-devices?kind=camera",
      "/iot-devices?status=gone",
      "/iot-readings?metric=noise",
      "/iot-access-events?outcome=maybe",
      "/iot-energy-suggestions?decision=maybe",
    ]) {
      expect((await get(path)).status, path).toBe(400);
    }
  });

  it("redacts both subject and device references", async () => {
    const events = ROUTES["/iot-access-events"].parse(
      await (await get("/iot-access-events")).json(),
    );
    expect(events.items.length).toBeGreaterThan(0);
    expect(events.items.every((e) => e.subjectId === null && e.clientId === e.id)).toBe(true);
  });
  it("refuses to list one person's movements", async () => {
    const event = mockDb.iotAccessEvents.find((row) => row.id === IOT_EVENT.rvLearnerOut);
    for (const value of [event?.subjectId ?? "", ""]) {
      const response = await get(`/iot-access-events?subjectId=${value}`);
      expect(response.status).toBe(400);
    }
  });

  it("opens each list only with its own right", async () => {
    const opened = async (code: string) => {
      resetMockDb();
      mockDb.roles = mockDb.roles.map((role) => ({
        ...role,
        permissions: [...role.permissions.filter((c) => !c.startsWith("m80.")), code],
      }));
      const statuses = await Promise.all(PATHS.map(async (path) => (await get(path)).status));
      expect(statuses.every((status) => status === 200 || status === 403)).toBe(true);
      return PATHS.filter((_, index) => statuses[index] === 200);
    };
    const [devices, identities, readings, meters, events, suggestions] = PATHS;
    expect(await opened("m80.devices.read")).toEqual([devices, readings, meters]);
    expect(await opened("m80.devices.manage")).toEqual([devices, identities, readings, meters]);
    expect(await opened("m80.access.read")).toEqual([devices, events]);
    expect(await opened("m80.energy.decide")).toEqual([devices, readings, meters, suggestions]);
  });

  it("never sends a private key, template or score", async () => {
    for (const path of PATHS) {
      const text = await (await get(path)).text();
      expect(text, path).not.toMatch(/privateKey|private_key|BEGIN |template|score|openbao/i);
    }
  });

  it("denies other roles and tenants without the module", async () => {
    for (const path of PATHS) {
      for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        expect((await get(path, userId)).status, `${userId} ${path}`).toBe(403);
      }
      const response = await get(path, USER.lsPriya, TENANT.littleSteps);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
