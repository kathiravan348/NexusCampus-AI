import {
  CameraNoticeSchema,
  CameraViewerChoicesSchema,
  CameraViewerEntrySchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { INSTITUTION, TENANT } from "../fixtures";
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
const call = (method: string, path: string, body?: unknown, role = "admin") =>
  fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user(role),
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const status = async (path: string, body: unknown = {}, role = "admin") =>
  (await call("POST", path, body, role)).status;
const listed = async () =>
  pageSchema(CameraViewerEntrySchema).parse(await (await call("GET", "/camera-viewers")).json())
    .items;

const choice = {
  staffProfileId: "rp-rv-amira-staff",
  cameraIds: ["cam-rv-south-gate"],
  weekdays: [3, 1],
  startTime: "08:00",
  endTime: "15:00",
  from: "2026-12-14",
  to: "2027-12-01",
};
const room = { ...choice, cameraIds: ["cam-rv-s1"] };
const rule = {
  institutionId: INSTITUTION.riversideSchool,
  basis: "Checked with our lawyer",
  rulesChecked: true,
  peopleTold: true,
};

describe("M92 who may watch", () => {
  it("offers staff whose role allows it, and no driver for a classroom", async () => {
    const choices = CameraViewerChoicesSchema.parse(
      await (await call("GET", "/camera-viewer-choices")).json(),
    );
    const south = choices.people.find((row) => row.staffProfileId === "rp-rv-amira-staff")!;
    expect(south.classroomCampusIds).toEqual(["cmp-rv-south"]);
    // Drives a school bus in the demo.
    const north = choices.people.find((row) => row.staffProfileId === "rp-rv-tom-staff")!;
    expect(north).toMatchObject({ campusIds: ["cmp-rv-north"], classroomCampusIds: [] });
    expect(choices.people.some((row) => row.staffProfileId === "rp-rv-helen-staff")).toBe(false);
    expect(choices.institutions[0]).toMatchObject({ rule: null, mayChange: true });
  });

  it("refuses the wrong person, place and days, and keeps a good choice until it is ended", async () => {
    for (const change of [
      { staffProfileId: "rp-rv-grace-guardian" },
      { staffProfileId: "rp-rv-oliver-learner" },
      { staffProfileId: "rp-rv-helen-staff" },
      { staffProfileId: "rp-rv-tom-staff" },
      { cameraIds: ["cam-rv-south-gate", "cam-rv-gate"] },
      { cameraIds: ["cam-ax-entrance"] },
      { from: "2026-12-01", to: "2026-12-02" },
      { endTime: "07:00" },
    ])
      expect(await status("/camera-viewers", { ...choice, ...change })).toBe(422);
    const made = CameraViewerEntrySchema.parse(
      await (await call("POST", "/camera-viewers", choice)).json(),
    );
    expect(made).toMatchObject({ weekdays: [1, 3], qualifies: true, campusId: "cmp-rv-south" });
    expect(await status(`/camera-viewers/${made.id}/end`)).toBe(200);
    expect(await status(`/camera-viewers/${made.id}/end`)).toBe(409);
    expect(await status("/camera-viewers/none/end")).toBe(404);
  });

  it("locks classrooms, and ends their choices when they are locked again", async () => {
    expect(await status("/camera-viewers", room)).toBe(409);
    expect(await status("/camera-classroom-rules", { ...rule, peopleTold: false })).toBe(422);
    expect(await status("/camera-classroom-rules", rule)).toBe(201);
    expect(await status("/camera-classroom-rules", rule)).toBe(409);
    expect(await status("/camera-viewers", room)).toBe(201);
    const open = mockDb.cameraClassroomRules.find(
      (row) => row.endedAt === null && row.id !== "ccr-ax",
    )!;
    expect(await status(`/camera-classroom-rules/${open.id}/end`)).toBe(200);
    expect((await listed()).filter((row) => row.endedAt === null).map((row) => row.id)).toEqual([
      "cvw-rv-tom",
    ]);
    expect(await status("/camera-viewers", room)).toBe(409);
  });

  it("shows when a role no longer allows it", async () => {
    mockDb.roleAssignments = mockDb.roleAssignments.filter((row) => row.userId !== user("teacher"));
    expect((await listed()).find((row) => row.id === "cvw-rv-tom")?.qualifies).toBe(false);
  });

  it("is closed to a teacher, but tells everybody where cameras are", async () => {
    expect((await call("GET", "/camera-viewers", undefined, "teacher")).status).toBe(403);
    expect(await status("/camera-viewers", choice, "teacher")).toBe(403);
    const told = async (role: string) =>
      CameraNoticeSchema.parse(
        await (await call("GET", "/camera-notice", undefined, role)).json(),
      ).campuses.map((row) => row.places);
    expect(await told("guardian")).toEqual([
      ["entrance", "corridor", "classroom", "vehicle"],
      ["entrance", "classroom"],
    ]);
    expect(await told("learner")).toHaveLength(1);
  });
});
