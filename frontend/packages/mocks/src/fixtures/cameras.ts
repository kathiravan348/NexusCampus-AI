import type { Camera, CameraProblem, CameraRecorder } from "@nexus/contracts";
import { CAMPUS, INSTITUTION, TENANT } from "./ids";
import { ROOM } from "./ids-stage3";
import { VEHICLE } from "./ids-stage6-transport";

/** Stable M92 demo recorders and cameras (D16, NEX-866). They lead nowhere: no address or sign-in is saved. */
const createdAt = "2026-12-01T09:00:00Z";
const checkedAt = "2026-12-26T06:30:00Z";
const riverside = { tenantId: TENANT.riverside, institutionId: INSTITUTION.riversideSchool };
const north = { ...riverside, campusId: CAMPUS.riversideNorth };
const south = { ...riverside, campusId: CAMPUS.riversideSouth };
const apex = { tenantId: TENANT.apex, institutionId: INSTITUTION.apex, campusId: CAMPUS.apex };

export const CAMERA_RECORDER = {
  rvNorth: "crc-rv-north",
  rvSouth: "crc-rv-south",
  rvBus: "crc-rv-bus",
  axMain: "crc-ax-main",
} as const;

const recorder = (
  id: string,
  place: typeof north | typeof south | typeof apex,
  name: string,
  protocol: CameraRecorder["protocol"],
  health: Partial<CameraRecorder> = {},
): CameraRecorder => ({
  id,
  ...place,
  name,
  protocol,
  accessSaved: false,
  health: null,
  checkedAt: null,
  clockOffsetSeconds: null,
  reports: [],
  active: true,
  createdAt,
  ...health,
});

export const CAMERA_RECORDERS: readonly CameraRecorder[] = [
  recorder(CAMERA_RECORDER.rvNorth, north, "North building recorder", "onvif", {
    health: "ok",
    checkedAt,
    clockOffsetSeconds: 240,
    reports: ["clock", "signal", "picture", "recording"],
  }),
  recorder(CAMERA_RECORDER.rvSouth, south, "South building recorder", "onvif", {
    health: "unreachable",
    checkedAt,
  }),
  recorder(CAMERA_RECORDER.rvBus, north, "School bus recorder", "rtsp"),
  recorder(CAMERA_RECORDER.axMain, apex, "Main building recorder", "onvif", {
    health: "ok",
    checkedAt,
    clockOffsetSeconds: 2,
    reports: ["clock"],
  }),
];

const camera = (
  id: string,
  recorderId: string,
  channel: number,
  name: string,
  placeKind: Camera["placeKind"],
  placeId: string | null = null,
  active = true,
): Camera => {
  const { tenantId, institutionId, campusId } = CAMERA_RECORDERS.find(
    (row) => row.id === recorderId,
  )!;
  const place = { tenantId, institutionId, campusId, recorderId };
  return { id, ...place, channel, name, placeKind, placeId, active, createdAt };
};

export const CAMERAS: readonly Camera[] = [
  camera("cam-rv-gate", CAMERA_RECORDER.rvNorth, 1, "Main gate", "entrance"),
  camera("cam-rv-corridor", CAMERA_RECORDER.rvNorth, 2, "Ground floor corridor", "corridor"),
  camera("cam-rv-n101", CAMERA_RECORDER.rvNorth, 3, "Room 101", "classroom", ROOM.rvNorth[0]),
  camera("cam-rv-yard-old", CAMERA_RECORDER.rvNorth, 4, "Old yard camera", "outdoor", null, false),
  camera("cam-rv-south-gate", CAMERA_RECORDER.rvSouth, 1, "South gate", "entrance"),
  camera("cam-rv-bus", CAMERA_RECORDER.rvBus, 1, "Bus door", "vehicle", VEHICLE.bus.rv),
  camera("cam-ax-entrance", CAMERA_RECORDER.axMain, 1, "Entrance", "entrance"),
];

const problem = (
  id: string,
  recorderId: string,
  cameraId: string | null,
  kind: CameraProblem["kind"],
  startedAt: string,
  endedAt: string | null = null,
): CameraProblem => {
  const { tenantId, institutionId, campusId } = CAMERA_RECORDERS.find(
    (row) => row.id === recorderId,
  )!;
  const place = { tenantId, institutionId, campusId, recorderId };
  return { id, ...place, cameraId, kind, startedAt, endedAt };
};

export const CAMERA_PROBLEMS: readonly CameraProblem[] = [
  problem("cpr-rv-south", CAMERA_RECORDER.rvSouth, null, "offline", "2026-12-26T06:10:00Z"),
  problem("cpr-rv-clock", CAMERA_RECORDER.rvNorth, null, "clock", "2026-12-25T18:00:00Z"),
  problem(
    "cpr-rv-covered",
    CAMERA_RECORDER.rvNorth,
    "cam-rv-corridor",
    "covered",
    "2026-12-24T11:20:00Z",
  ),
  problem(
    "cpr-rv-gap",
    CAMERA_RECORDER.rvNorth,
    "cam-rv-n101",
    "gap",
    "2026-12-10T04:00:00Z",
    "2026-12-11T05:30:00Z",
  ),
];
