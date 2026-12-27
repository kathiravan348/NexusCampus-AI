import {
  CameraIncidentCheckInputSchema,
  CameraIncidentCheckSchema,
  CameraIncidentSchema,
  pageSchema,
  type Camera,
  type CameraIncidentCamera,
} from "@nexus/contracts";
import { entitled, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { sosReports } from "./m52-crew";
import { nameOf } from "./m92-viewers";
import { BadBody, onlineWrite } from "./online-write";
import { found, get, list } from "./route";
import { newId } from "./write";

/** M92 from an incident to the recorder (NEX-870, D351), as the backend's `m92/incidents.py`. */
const READ = { module: "M92", permission: "m92.cameras.read" } as const;
const SHOWN = ["offline", "covered", "gap"] as const;

const campusOf = (id: string) => mockDb.campuses.find((row) => row.id === id);
/** Every one of the rights holds at that campus. */
function holds(viewer: Viewer, campusId: string, ...rights: readonly string[]): boolean {
  const campus = campusOf(campusId);
  return (
    campus !== undefined &&
    rights.every((right) => allowedAt(viewer, right, campus.institutionId, campus.id))
  );
}

/** The incidents that the viewer sees in their own module too, and which cameras show each of them. */
function incidents(viewer: Viewer) {
  const buses = sosReports(viewer.tenantId).flatMap((row) => {
    const route = mockDb.transportRoutes.find((item) => item.id === row.trip.routeId);
    const bus = mockDb.vehicles.find((item) => item.id === row.vehicleId);
    if (!entitled(viewer.tenantId, "M52") || !route || !bus) return [];
    if (!holds(viewer, route.campusId, "m52.transport.manage", "m85.emergency.manage")) return [];
    return [
      {
        ...{ id: row.id, kind: "bus_sos" as const, at: row.at },
        ...{ placeName: route.name, vehiclePlate: bus.plate },
        shows: (camera: Camera) => camera.placeKind === "vehicle" && camera.placeId === bus.id,
      },
    ];
  });
  const refusals = ofTenant(mockDb.visitorPasses, viewer.tenantId).flatMap((pass) => {
    if (!entitled(viewer.tenantId, "M60") || pass.deniedAt === null) return [];
    if (!holds(viewer, pass.campusId, "m60.visitor.read")) return [];
    return [
      {
        ...{ id: pass.id, kind: "gate_refusal" as const, at: pass.deniedAt },
        ...{ placeName: campusOf(pass.campusId)?.name ?? "", vehiclePlate: null },
        shows: (camera: Camera) =>
          camera.placeKind === "entrance" && camera.campusId === pass.campusId,
      },
    ];
  });
  return [...buses, ...refusals].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at) || a.id.localeCompare(b.id),
  );
}
type Incident = ReturnType<typeof incidents>[number];

const camerasOf = (viewer: Viewer, incident: Incident) =>
  ofTenant(mockDb.cameras, viewer.tenantId)
    .filter((row) => incident.shows(row) && holds(viewer, row.campusId, READ.permission))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));

function entry(camera: Camera, incident: Incident): CameraIncidentCamera {
  const recorder = found(mockDb.cameraRecorders.find((row) => row.id === camera.recorderId));
  const at = Date.parse(incident.at);
  const ofRecorder = mockDb.cameraProblems.filter((row) => row.recorderId === recorder.id);
  const moved = ofRecorder.some(
    (row) =>
      row.kind === "clock" &&
      (Date.parse(row.startedAt) > at || (row.endedAt !== null && Date.parse(row.endedAt) > at)),
  );
  const wrong = ofRecorder.filter(
    (row) =>
      (row.cameraId === null || row.cameraId === camera.id) &&
      Date.parse(row.startedAt) <= at &&
      (row.endedAt === null || Date.parse(row.endedAt) >= at),
  );
  const last = mockDb.cameraIncidentChecks
    .filter(
      (row) =>
        row.incidentKind === incident.kind &&
        row.incidentId === incident.id &&
        row.cameraId === camera.id,
    )
    .at(-1);
  const offset = recorder.clockOffsetSeconds;
  return {
    id: camera.id,
    name: camera.name,
    channel: camera.channel,
    active: camera.active && recorder.active,
    recorderName: recorder.name,
    clock: offset === null ? "unknown" : moved ? "changed" : "known",
    clockOffsetSeconds: offset,
    problems: SHOWN.filter((kind) => wrong.some((row) => row.kind === kind)),
    check: last
      ? {
          result: last.result,
          checkedByName: nameOf(last.staffProfileId),
          checkedAt: last.checkedAt,
        }
      : null,
  };
}

export const m92IncidentHandlers = [
  get("/camera-incidents", READ, (ctx) =>
    list(
      ctx,
      incidents(ctx.viewer).map((row) => {
        const { id, kind, at, placeName, vehiclePlate } = row;
        const cameras = camerasOf(ctx.viewer, row).map((camera) => entry(camera, row));
        return { id, kind, at, placeName, vehiclePlate, cameras };
      }),
      pageSchema(CameraIncidentSchema),
    ),
  ),
  onlineWrite("post", "/camera-incident-checks", READ, ({ viewer, staffId, now, input }) => {
    const body = input(CameraIncidentCheckInputSchema);
    const incident = found(
      incidents(viewer).find((row) => row.kind === body.incidentKind && row.id === body.incidentId),
    );
    const camera = camerasOf(viewer, incident).find((row) => row.id === body.cameraId);
    if (!camera) throw new BadBody(["cameraId"]);
    const { tenantId, institutionId, campusId } = camera;
    const place = { tenantId, institutionId, campusId };
    const made = { id: newId("cic"), ...place, ...body, staffProfileId: staffId, checkedAt: now };
    const row = CameraIncidentCheckSchema.parse(made);
    return {
      row,
      status: 201,
      targetType: "cameraIncidentCheck",
      fields: ["incidentKind", "incidentId", "cameraId", "result"],
      apply: () => mockDb.cameraIncidentChecks.push(row),
    };
  }),
];
