import { describe, expect, it } from "vitest";
import {
  CameraPlaceKindSchema,
  CameraRecorderSchema,
  CameraSchema,
  CameraViewerSchema,
  CameraViewingSchema,
  PRIVATE_PLACE_KINDS,
} from "./cameras";

const at = "2026-12-26T08:00:00Z";
const owned = { id: "x-1", tenantId: "ten-1", institutionId: "ins-1", campusId: "cam-1" };
const recorder = {
  ...owned,
  name: "Main building",
  protocol: "onvif",
  active: true,
  createdAt: at,
};
const camera = {
  ...owned,
  recorderId: "rec-1",
  channel: 3,
  name: "Front gate",
  placeKind: "entrance",
  placeId: null,
  active: true,
  createdAt: at,
};
const viewer = {
  id: "cvw-1",
  tenantId: "ten-1",
  staffProfileId: "prf-1",
  cameraIds: ["x-1"],
  weekdays: [1, 2, 3],
  startTime: "08:00",
  endTime: "16:00",
  from: "2026-12-26",
  to: "2027-03-31",
  chosenByStaffProfileId: "prf-2",
  createdAt: at,
  endedAt: null,
};
const viewing = {
  id: "cvl-1",
  tenantId: "ten-1",
  cameraId: "x-1",
  viewerId: "cvw-1",
  staffProfileId: "prf-1",
  startedAt: at,
  endedAt: null,
  endReason: null,
};

describe("M92 cameras", () => {
  it("takes a recorder, a camera, a viewer and a viewing", () => {
    expect(CameraRecorderSchema.parse(recorder)).toEqual(recorder);
    expect(CameraSchema.parse(camera)).toEqual(camera);
    expect(CameraViewerSchema.parse(viewer)).toEqual(viewer);
    expect(CameraViewingSchema.parse(viewing)).toEqual(viewing);
  });

  it("never carries how to reach a recorder, or a picture", () => {
    for (const secret of ["address", "host", "url", "username", "password", "snapshot"]) {
      expect(CameraRecorderSchema.safeParse({ ...recorder, [secret]: "x" }).success).toBe(false);
      expect(CameraSchema.safeParse({ ...camera, [secret]: "x" }).success).toBe(false);
      expect(CameraViewingSchema.safeParse({ ...viewing, [secret]: "x" }).success).toBe(false);
    }
  });

  it("knows no private place", () => {
    for (const kind of PRIVATE_PLACE_KINDS)
      expect(CameraPlaceKindSchema.safeParse(kind).success, kind).toBe(false);
  });

  it("names the room or the vehicle, and only there", () => {
    for (const placeKind of ["classroom", "vehicle"]) {
      expect(CameraSchema.safeParse({ ...camera, placeKind }).success).toBe(false);
      expect(CameraSchema.safeParse({ ...camera, placeKind, placeId: "rom-1" }).success).toBe(true);
    }
    expect(CameraSchema.safeParse({ ...camera, placeId: "rom-1" }).success).toBe(false);
  });

  it.each([
    { endTime: "08:00" },
    { to: "2026-12-25" },
    { cameraIds: [] },
    { cameraIds: ["x-1", "x-1"] },
    { weekdays: [] },
    { weekdays: [1, 1] },
    { weekdays: [8] },
    { chosenByStaffProfileId: "prf-1" },
  ])("refuses a viewer with %o", (change) => {
    expect(CameraViewerSchema.safeParse({ ...viewer, ...change }).success).toBe(false);
  });

  it("keeps the end and its reason together", () => {
    const ended = { ...viewing, endedAt: "2026-12-26T08:05:00Z", endReason: "access_ended" };
    expect(CameraViewingSchema.safeParse(ended).success).toBe(true);
    expect(CameraViewingSchema.safeParse({ ...ended, endReason: null }).success).toBe(false);
    expect(CameraViewingSchema.safeParse({ ...viewing, endReason: "closed" }).success).toBe(false);
    expect(
      CameraViewingSchema.safeParse({ ...ended, endedAt: "2026-12-26T07:00:00Z" }).success,
    ).toBe(false);
  });
});
