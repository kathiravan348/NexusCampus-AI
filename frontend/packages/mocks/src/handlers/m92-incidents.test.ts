import {
  CameraIncidentCheckSchema,
  CameraIncidentSchema,
  pageSchema,
  type CameraIncident,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT } from "../fixtures";
import { VEHICLE } from "../fixtures/ids-stage6-transport";
import { DEMO_PERSONAS } from "../fixtures/rbac";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const TOM = "rp-rv-tom-staff";
const HELEN = "rp-rv-helen-staff";
const persona = (role: string) =>
  DEMO_PERSONAS.find(
    (row) => row.tenantId === TENANT.riverside && row.labelKey === `m02.persona.${role}`,
  )!.userId;
const tom = mockDb.users.find(
  (row) => row.personId === mockDb.roleProfiles.find((p) => p.id === TOM)?.personId,
)!.id;
const call = (method: string, path: string, body?: unknown, user = persona("admin")) =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const shown = async (): Promise<readonly CameraIncident[]> =>
  pageSchema(CameraIncidentSchema).parse(await (await call("GET", "/camera-incidents")).json())
    .items;
const refused = {
  incidentKind: "gate_refusal",
  incidentId: "vp-rv-denied",
  cameraId: "cam-rv-gate",
  result: "found",
};

describe("M92 from an incident to the recorder", () => {
  it("names the gate camera, says that the clock moved since, and names nobody", async () => {
    const rows = await shown();
    expect(rows).toMatchObject([
      {
        id: "vp-rv-denied",
        kind: "gate_refusal",
        at: "2026-12-16T07:00:00Z",
        cameras: [{ id: "cam-rv-gate", clock: "changed", clockOffsetSeconds: 240, check: null }],
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("Alex Morgan");
    mockDb.cameraProblems = [];
    expect((await shown())[0]?.cameras[0]?.clock).toBe("known");
    mockDb.cameraRecorders = mockDb.cameraRecorders.map((row) => ({
      ...row,
      clockOffsetSeconds: null,
    }));
    expect((await shown())[0]?.cameras[0]?.clock).toBe("unknown");
  });

  it("follows an SOS to the camera of that bus, also after it was taken over", async () => {
    const trip = mockDb.transportTrips.find(
      (row) => row.tenantId === TENANT.riverside && row.vehicleId === VEHICLE.bus.rv,
    )!;
    Object.assign(trip, {
      date: tenantDate(TENANT.riverside),
      status: "running",
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      endedAt: null,
    });
    const plan = { takerId: HELEN, backupId: null, dispatchPhone: "+442071234567" };
    const duty = await call("POST", `/transport-trips/${trip.id}/duty`, plan);
    expect(duty.status).toBe(200);
    const report = { kind: "sos", brakes: false, doors: false, kit: false, tripId: trip.id };
    const sent = {
      ...report,
      vehicleId: trip.vehicleId,
      clientId: crypto.randomUUID(),
      at: new Date().toISOString(),
    };
    const made = await call("POST", "/bus-crew-reports", sent);
    expect(made.status).toBe(200);
    const { id } = (await made.json()) as { id: string };
    await call("POST", `/bus-crew-reports/${id}/acknowledge`, {});
    expect((await shown())[0]).toMatchObject({
      id,
      kind: "bus_sos",
      at: sent.at,
      cameras: [{ id: "cam-rv-bus", clock: "unknown", clockOffsetSeconds: null }],
    });
  });

  it("keeps every check and shows the newest", async () => {
    const first = await call("POST", "/camera-incident-checks", {
      ...refused,
      result: "not_found",
    });
    expect(first.status).toBe(201);
    CameraIncidentCheckSchema.parse(await first.json());
    await call("POST", "/camera-incident-checks", refused);
    expect(mockDb.cameraIncidentChecks).toHaveLength(2);
    expect((await shown())[0]?.cameras[0]?.check).toMatchObject({
      result: "found",
      checkedByName: "Helen Carter",
    });
    const wrong = { ...refused, cameraId: "cam-rv-corridor" };
    expect((await call("POST", "/camera-incident-checks", wrong)).status).toBe(422);
    const other = { ...refused, incidentKind: "bus_sos" };
    expect((await call("POST", "/camera-incident-checks", other)).status).toBe(404);
  });

  it("is closed to people without the camera right", async () => {
    for (const user of [tom, persona("guardian")]) {
      expect((await call("GET", "/camera-incidents", undefined, user)).status).toBe(403);
      expect((await call("POST", "/camera-incident-checks", refused, user)).status).toBe(403);
    }
  });
});
