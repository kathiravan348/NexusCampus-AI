import {
  CameraPlacesSchema,
  CameraProblemSchema,
  CameraRecorderSchema,
  CameraSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMERA_RECORDER, CAMPUS, ROOM, TENANT } from "../fixtures";
import { DEMO_PERSONAS } from "../fixtures/rbac";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const user = (role: string) =>
  DEMO_PERSONAS.find(
    (row) => row.tenantId === TENANT.riverside && row.labelKey === `m02.persona.${role}`,
  )!.userId;

function call(method: string, path: string, body?: unknown, role = "admin") {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user(role),
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const access = { address: "192.168.10.20", port: 554, username: "viewer", password: "demo-only" };
const recorder = { campusId: CAMPUS.riversideNorth, name: "Gate", protocol: "onvif", access };
const camera = {
  recorderId: CAMERA_RECORDER.rvNorth,
  channel: 9,
  name: "Side gate",
  placeKind: "entrance",
  placeId: null,
  noPrivateView: true,
};

describe("M92 cameras", () => {
  it("lists the tenant's recorders, cameras and places, for people with the right only", async () => {
    const recorders = pageSchema(CameraRecorderSchema).parse(
      await (await call("GET", "/camera-recorders")).json(),
    );
    const cameras = pageSchema(CameraSchema).parse(await (await call("GET", "/cameras")).json());
    expect(recorders.total).toBe(3);
    expect(cameras.items.every((row) => row.tenantId === TENANT.riverside)).toBe(true);
    const places = CameraPlacesSchema.parse(await (await call("GET", "/camera-places")).json());
    expect(places.campuses).toHaveLength(2);
    for (const role of ["teacher", "guardian", "learner"])
      for (const path of ["/camera-recorders", "/cameras", "/camera-places"])
        expect((await call("GET", path, undefined, role)).status, role + path).toBe(403);
  });

  it("forgets the address and the sign-in of a recorder", async () => {
    const made = await call("POST", "/camera-recorders", recorder);
    expect(made.status).toBe(201);
    const text = await made.text();
    expect(CameraRecorderSchema.parse(JSON.parse(text)).accessSaved).toBe(true);
    const kept = text + JSON.stringify([mockDb.cameraRecorders, mockDb.auditEvents]);
    for (const secret of [access.address, access.password]) expect(kept).not.toContain(secret);
    const open = { ...recorder, access: { ...access, address: "8.8.8.8" } };
    expect((await call("POST", "/camera-recorders", open)).status).toBe(422);
  });

  it("lists problems now first, and ends them when a person switches off", async () => {
    const problems = async () =>
      pageSchema(CameraProblemSchema).parse(await (await call("GET", "/camera-problems")).json())
        .items;
    const before = await problems();
    expect(before.map((row) => row.endedAt === null)).toEqual([true, true, true, false]);
    await call("PATCH", "/cameras/cam-rv-corridor", { name: "Corridor", active: false });
    expect((await problems()).filter((row) => row.endedAt === null)).toHaveLength(2);
    const south = `/camera-recorders/${CAMERA_RECORDER.rvSouth}`;
    const changed = await call("PATCH", south, { name: "South", active: true, access });
    expect(await changed.json()).toMatchObject({ health: null, checkedAt: null, reports: [] });
    expect((await problems()).filter((row) => row.endedAt === null)).toHaveLength(1);
    expect((await call("GET", "/camera-problems", undefined, "teacher")).status).toBe(403);
  });

  it("refuses private places, unknown rooms and a taken channel", async () => {
    const status = async (change: object) =>
      (await call("POST", "/cameras", { ...camera, ...change })).status;
    expect(await status({ placeKind: "toilet" })).toBe(422);
    expect(await status({ noPrivateView: false })).toBe(422);
    expect(await status({ placeKind: "classroom", placeId: ROOM.rvSouth[0] })).toBe(422);
    expect(await status({ placeKind: "classroom", placeId: ROOM.rvNorth[1] })).toBe(201);
    expect(await status({})).toBe(409);
    expect(await status({ channel: 4 })).toBe(201);
    // The old camera of channel 4 cannot come back while the new one uses it.
    const back = await call("PATCH", "/cameras/cam-rv-yard-old", { name: "Yard", active: true });
    expect(back.status).toBe(409);
    expect(
      (await call("PATCH", "/cameras/cam-ax-entrance", { name: "x", active: false })).status,
    ).toBe(404);
  });
});
