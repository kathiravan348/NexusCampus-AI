import {
  CameraChangeInputSchema,
  CameraInputSchema,
  CameraPlacesSchema,
  CameraProblemSchema,
  CameraRecorderChangeInputSchema,
  CameraRecorderInputSchema,
  CameraRecorderSchema,
  CameraSchema,
  pageSchema,
  type CameraInput,
  type CameraProblem,
  type CameraRecorder,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { BadBody, onlineWrite, ownRow, replaceRow } from "./online-write";
import { get, list, ok } from "./route";
import { newId } from "./write";

/**
 * M92 camera and recorder list (NEX-866, D346, D347), as the backend's `m92/router.py`. The mock forgets the address
 * and the sign-in at once: it only remembers that they were given.
 */
const READ = "m92.cameras.read";
const MANAGE = "m92.cameras.manage";
const ANY = { module: "M92", permission: [READ, MANAGE] } as const;
const CHANGE = { module: "M92", permission: MANAGE } as const;
const TEACHING_ROOMS = new Set(["classroom", "lab", "hall", "library", "sports"]);

interface Placed {
  readonly tenantId: string;
  readonly institutionId: string;
  readonly campusId: string;
}

/** Rows at a place of one of the rights. */
const here = <T extends Placed>(viewer: Viewer, rows: readonly T[], ...codes: string[]): T[] =>
  ofTenant(rows, viewer.tenantId).filter((row) =>
    codes.some((code) => allowedAt(viewer, code, row.institutionId, row.campusId)),
  );

const refused = (path: string) => new BadBody([path]);

const campusesAt = (viewer: Viewer, ...codes: string[]) =>
  ofTenant(mockDb.campuses, viewer.tenantId).filter((row) =>
    codes.some((code) => allowedAt(viewer, code, row.institutionId, row.id)),
  );

/** The recorder is in use and no other active camera has the channel. */
function mustBeFree(recorderId: string, channel: number): void {
  const recorder = mockDb.cameraRecorders.find((row) => row.id === recorderId);
  const taken = mockDb.cameras.some(
    (row) => row.recorderId === recorderId && row.channel === channel && row.active,
  );
  if (!recorder?.active || taken) throw new ApiFailure("conflict");
}

function checkPlace(viewer: Viewer, input: CameraInput, recorder: CameraRecorder): void {
  const known =
    input.placeKind === "classroom"
      ? ofTenant(mockDb.rooms, viewer.tenantId).some(
          (room) =>
            room.id === input.placeId &&
            room.active &&
            TEACHING_ROOMS.has(room.kind) &&
            room.institutionId === recorder.institutionId &&
            (room.campusId === null || room.campusId === recorder.campusId),
        )
      : input.placeKind !== "vehicle" ||
        ofTenant(mockDb.vehicles, viewer.tenantId).some(
          (vehicle) => vehicle.id === input.placeId && vehicle.active,
        );
  if (!known) throw refused("placeId");
}

const UNCHECKED = {
  health: null,
  checkedAt: null,
  clockOffsetSeconds: null,
  reports: [] as CameraRecorder["reports"],
};

/** Switched off, or reached in another way: nothing found before is wrong any more. */
function endProblems(now: string, which: (problem: CameraProblem) => boolean): void {
  mockDb.cameraProblems = mockDb.cameraProblems.map((problem) =>
    problem.endedAt === null && which(problem) ? { ...problem, endedAt: now } : problem,
  );
}

export const m92Handlers = [
  get("/camera-recorders", ANY, (ctx) =>
    list(
      ctx,
      here(ctx.viewer, mockDb.cameraRecorders, READ, MANAGE),
      pageSchema(CameraRecorderSchema),
    ),
  ),
  get("/cameras", ANY, (ctx) =>
    list(
      ctx,
      here(ctx.viewer, mockDb.cameras, READ, MANAGE).sort(
        (a, b) => a.recorderId.localeCompare(b.recorderId) || a.channel - b.channel,
      ),
      pageSchema(CameraSchema),
    ),
  ),
  get("/camera-problems", ANY, (ctx) =>
    list(
      ctx,
      here(ctx.viewer, mockDb.cameraProblems, READ, MANAGE).sort(
        (a, b) =>
          Number(a.endedAt !== null) - Number(b.endedAt !== null) ||
          b.startedAt.localeCompare(a.startedAt),
      ),
      pageSchema(CameraProblemSchema),
    ),
  ),
  get("/camera-places", ANY, ({ viewer }) => {
    const campuses = campusesAt(viewer, READ, MANAGE);
    const ids = new Set<string>(campuses.map((row) => row.id));
    const schools = new Set<string>(campuses.map((row) => row.institutionId));
    return ok(CameraPlacesSchema, {
      campuses: campuses.map(({ id, name }) => ({ id, name })),
      rooms: ofTenant(mockDb.rooms, viewer.tenantId)
        .filter((row) =>
          row.campusId === null ? schools.has(row.institutionId) : ids.has(row.campusId),
        )
        .map(({ id, name, institutionId, campusId, active, kind }) => ({
          id,
          name,
          institutionId,
          campusId,
          usable: active && TEACHING_ROOMS.has(kind),
        })),
      vehicles: ofTenant(mockDb.vehicles, viewer.tenantId).map(({ id, plate, active }) => ({
        id,
        plate,
        usable: active,
      })),
    });
  }),
  onlineWrite("post", "/camera-recorders", CHANGE, ({ viewer, now, input }) => {
    const { campusId, name, protocol } = input(CameraRecorderInputSchema);
    const campus = campusesAt(viewer, MANAGE).find((row) => row.id === campusId);
    if (!campus) throw refused("campusId");
    const row = CameraRecorderSchema.parse({
      campusId,
      name,
      protocol,
      id: newId("camera-recorder"),
      tenantId: viewer.tenantId,
      institutionId: campus.institutionId,
      accessSaved: true,
      ...UNCHECKED,
      active: true,
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "cameraRecorder",
      fields: ["campusId", "name", "protocol", "access"],
      apply: () => mockDb.cameraRecorders.push(row),
    };
  }),
  onlineWrite("patch", "/camera-recorders/:id", CHANGE, ({ viewer, id, now, input }) => {
    const old = ownRow(here(viewer, mockDb.cameraRecorders, MANAGE), viewer, id);
    const { access, ...values } = input(CameraRecorderChangeInputSchema);
    const again = access !== null || !values.active;
    const row = {
      ...old,
      ...values,
      ...(again && UNCHECKED),
      accessSaved: old.accessSaved || access !== null,
    };
    return {
      row,
      targetType: "cameraRecorder",
      fields: access === null ? ["name", "active"] : ["name", "active", "access"],
      apply: () => {
        mockDb.cameraRecorders = replaceRow(mockDb.cameraRecorders, row);
        if (again) endProblems(now, (problem) => problem.recorderId === id);
      },
    };
  }),
  onlineWrite("post", "/cameras", CHANGE, ({ viewer, now, input }) => {
    const values = input(CameraInputSchema);
    const recorder = here(viewer, mockDb.cameraRecorders, MANAGE).find(
      (row) => row.id === values.recorderId,
    );
    if (!recorder) throw refused("recorderId");
    checkPlace(viewer, values, recorder);
    mustBeFree(recorder.id, values.channel);
    const { tenantId, institutionId, campusId } = recorder;
    const row = CameraSchema.parse({
      name: values.name,
      channel: values.channel,
      placeKind: values.placeKind,
      placeId: values.placeId,
      recorderId: recorder.id,
      id: newId("camera"),
      tenantId,
      institutionId,
      campusId,
      active: true,
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "camera",
      fields: ["recorderId", "channel", "name", "placeKind", "placeId", "noPrivateView"],
      apply: () => mockDb.cameras.push(row),
    };
  }),
  onlineWrite("patch", "/cameras/:id", CHANGE, ({ viewer, id, now, input }) => {
    const old = ownRow(here(viewer, mockDb.cameras, MANAGE), viewer, id);
    const values = input(CameraChangeInputSchema);
    if (values.active && !old.active) mustBeFree(old.recorderId, old.channel);
    const row = { ...old, ...values };
    return {
      row,
      targetType: "camera",
      fields: ["name", "active"],
      apply: () => {
        mockDb.cameras = replaceRow(mockDb.cameras, row);
        if (!values.active) endProblems(now, (problem) => problem.cameraId === id);
      },
    };
  }),
];
