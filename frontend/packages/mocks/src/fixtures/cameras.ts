import type { Camera, CameraRecorder } from "@nexus/contracts";
import { CAMPUS, INSTITUTION, TENANT } from "./ids";
import { ROOM } from "./ids-stage3";
import { VEHICLE } from "./ids-stage6-transport";

/** Stable M92 demo recorders and cameras (D16, NEX-866). They lead nowhere: no address or sign-in is saved. */
const createdAt = "2026-12-01T09:00:00Z";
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
): CameraRecorder => ({
  id,
  ...place,
  name,
  protocol,
  accessSaved: false,
  active: true,
  createdAt,
});

export const CAMERA_RECORDERS: readonly CameraRecorder[] = [
  recorder(CAMERA_RECORDER.rvNorth, north, "North building recorder", "onvif"),
  recorder(CAMERA_RECORDER.rvSouth, south, "South building recorder", "onvif"),
  recorder(CAMERA_RECORDER.rvBus, north, "School bus recorder", "rtsp"),
  recorder(CAMERA_RECORDER.axMain, apex, "Main building recorder", "onvif"),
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
