import {
  CameraAccessSchema,
  CameraConnectSchema,
  CameraViewingEntrySchema,
  CameraViewingSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT } from "../fixtures";
import { DEMO_PERSONAS } from "../fixtures/rbac";
import { server } from "../node";

const TOM = "rp-rv-tom-staff";
/** A Wednesday, noon in London. */
const NOON = "2026-12-23T12:00:00Z";
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOON) });
});
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

const users = {
  tom: mockDb.users.find(
    (row) => row.personId === mockDb.roleProfiles.find((p) => p.id === TOM)?.personId,
  )!.id,
  admin: DEMO_PERSONAS.find(
    (row) => row.tenantId === TENANT.riverside && row.labelKey === "m02.persona.admin",
  )!.userId,
  guardian: DEMO_PERSONAS.find(
    (row) => row.tenantId === TENANT.riverside && row.labelKey === "m02.persona.guardian",
  )!.userId,
};
const call = (method: string, path: string, body?: unknown, who: keyof typeof users = "tom") =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: users[who],
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const watch = (cameraId = "cam-rv-gate", who?: keyof typeof users) =>
  call("POST", "/camera-viewings", { cameraId }, who);
const started = async () => CameraViewingSchema.parse(await (await watch()).json());
const seen = async (id: string) =>
  CameraViewingSchema.parse(await (await call("POST", `/camera-viewings/${id}/seen`, {})).json());

describe("M92 live view", () => {
  it("lets only the chosen person watch, only the chosen cameras, only in the hours", async () => {
    const access = CameraAccessSchema.parse(await (await call("GET", "/camera-access")).json());
    expect(access.choices).toMatchObject([{ id: "cvw-rv-tom", state: "now" }]);
    expect((await watch()).status).toBe(201);
    expect((await watch("cam-rv-south-gate")).status).toBe(403);
    expect((await watch("cam-rv-gate", "admin")).status).toBe(403);
    expect((await watch("cam-rv-gate", "guardian")).status).toBe(403);
    vi.setSystemTime("2026-12-23T16:00:00Z");
    expect((await watch()).status).toBe(403);
    vi.setSystemTime("2026-12-27T12:00:00Z");
    expect((await watch()).status).toBe(403);
  });

  it("keeps one view for each person, hidden from everybody else", async () => {
    const first = await started();
    const second = await started();
    expect((await seen(first.id)).endReason).toBe("closed");
    expect((await seen(second.id)).endReason).toBeNull();
    expect((await call("POST", `/camera-viewings/${second.id}/close`, {}, "admin")).status).toBe(
      404,
    );
    expect((await call("GET", "/camera-viewings")).status).toBe(403);
    const log = pageSchema(CameraViewingEntrySchema).parse(
      await (await call("GET", "/camera-viewings", undefined, "admin")).json(),
    );
    expect(log.items[0]).toMatchObject({ staffName: "Thomas Walsh", cameraName: "Main gate" });
    expect(log.total).toBe(5);
  });

  it("ends when the choice ends, the camera is switched off, the hours are over or the page is gone", async () => {
    const chosen = mockDb.cameraViewers.find((row) => row.id === "cvw-rv-tom")!;
    let id = (await started()).id;
    vi.setSystemTime("2026-12-23T16:00:00Z");
    expect((await seen(id)).endReason).toBe("hours_over");
    vi.setSystemTime(NOON);
    id = (await started()).id;
    vi.setSystemTime("2026-12-23T12:01:00Z");
    expect((await seen(id)).endReason).toBe("lost");
    id = (await started()).id;
    mockDb.cameras = mockDb.cameras.map((row) => ({ ...row, active: false }));
    expect((await seen(id)).endReason).toBe("access_ended");
    resetMockDb();
    id = (await started()).id;
    mockDb.cameraViewers = mockDb.cameraViewers.map((row) =>
      row.id === chosen.id ? { ...row, endedAt: new Date().toISOString() } : row,
    );
    expect((await seen(id)).endReason).toBe("access_ended");
    expect((await watch()).status).toBe(403);
  });

  it("says when there is no picture, and connects once", async () => {
    const { id } = await started();
    const offer = { offer: "v=0" };
    expect((await call("POST", `/camera-viewings/${id}/connect`, {})).status).toBe(422);
    const answer = await call("POST", `/camera-viewings/${id}/connect`, offer);
    expect(CameraConnectSchema.parse(await answer.json())).toEqual({
      answer: null,
      problem: "no_picture",
    });
    expect((await call("POST", `/camera-viewings/${id}/connect`, offer)).status).toBe(409);
    expect((await seen(id)).endReason).toBe("lost");
  });
});
