import {
  CameraAccessSchema,
  CameraConnectInputSchema,
  CameraConnectSchema,
  CameraViewingEntrySchema,
  CameraViewingInputSchema,
  CameraViewingSchema,
  pageSchema,
  type CameraViewer,
  type CameraViewing,
  type CameraViewingEnd,
} from "@nexus/contracts";
import { apiError, ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { demoPicture, stopPicture } from "./m92-picture";
import { isClassroom, may, nameOf, openRule } from "./m92-viewers";
import { watchers } from "./m92-watchers";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { get, list, ok, type RouteContext } from "./route";
import { newId, writeRoute } from "./write";

/** M92 live view (NEX-869, D350), as the backend's `m92/viewings.py` and `watching.py`. */
const LOG = "m92.viewings.read";
const MINE = { module: "M92", permission: null } as const;
const SILENT_MS = 45_000;
const CONNECT_WITHIN_MS = 60_000;
type Stop = Extract<CameraViewingEnd, "access_ended" | "hours_over">;

const inUse = (cameraId: string) =>
  mockDb.cameras.some(
    (row) =>
      row.id === cameraId &&
      row.active &&
      mockDb.cameraRecorders.some((rec) => rec.id === row.recorderId && rec.active),
  );

/** Why a choice does not let the person watch at this moment; null: it does. */
function stopOf(row: CameraViewer, now: Date): Stop | null {
  const who = watchers(row.tenantId).get(row.staffProfileId);
  const locked = row.cameraIds.some(isClassroom) && !openRule(row.institutionId);
  if (row.endedAt !== null || locked || !may(who, row.campusId, row.cameraIds))
    return "access_ended";
  const today = tenantDate(row.tenantId, now);
  const timeZone = mockDb.institutions.find((school) => school.id === row.institutionId)?.locale
    .timeZone;
  const clock = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  const open =
    row.from <= today &&
    today <= row.to &&
    row.weekdays.includes(weekday) &&
    row.startTime <= clock &&
    clock < row.endTime;
  return open ? null : "hours_over";
}

/** The last sign of life of each open view, per database: a reset database starts empty. */
const signs = new WeakMap<object, Map<string, number>>();
function signsOfLife(): Map<string, number> {
  const known = signs.get(mockDb.roleProfiles) ?? new Map<string, number>();
  signs.set(mockDb.roleProfiles, known);
  return known;
}

function end(row: CameraViewing, endReason: CameraViewingEnd): CameraViewing {
  if (row.endedAt !== null) return row;
  const ended = { ...row, endedAt: new Date().toISOString(), endReason };
  mockDb.cameraViewings = replaceRow(mockDb.cameraViewings, ended);
  stopPicture(row.id);
  return ended;
}

/** What the worker and the ending of a choice do on the server: here before each answer. */
function endWhatNoLongerStands(viewer: Viewer): void {
  const now = new Date();
  for (const row of ofTenant(mockDb.cameraViewings, viewer.tenantId)) {
    if (row.endedAt !== null) continue;
    const choice = mockDb.cameraViewers.find((chosen) => chosen.id === row.viewerId);
    const stop = choice && inUse(row.cameraId) ? stopOf(choice, now) : "access_ended";
    const last = signsOfLife().get(row.id) ?? Date.parse(row.startedAt);
    if (stop) end(row, stop);
    else if (last < now.getTime() - SILENT_MS) end(row, "lost");
  }
}

const profilesOf = (viewer: Viewer) =>
  ofTenant(mockDb.roleProfiles, viewer.tenantId)
    .filter((row) => row.personId === viewer.personId && row.kind === "staff")
    .map((row) => row.id as string);

function own(ctx: RouteContext): CameraViewing {
  endWhatNoLongerStands(ctx.viewer);
  const mine = profilesOf(ctx.viewer);
  const rows = mockDb.cameraViewings.filter((row) => mine.includes(row.staffProfileId));
  return ownRow(rows, ctx.viewer, ctx.params["id"] ?? "");
}

const cameraName = (id: string) => mockDb.cameras.find((row) => row.id === id)?.name ?? id;

export const m92ViewingHandlers = [
  get("/camera-access", { module: "M92" }, ({ viewer }) => {
    const today = tenantDate(viewer.tenantId);
    const mine = profilesOf(viewer);
    const states = { access_ended: "stopped", hours_over: "later" } as const;
    return ok(CameraAccessSchema, {
      ready: true,
      choices: ofTenant(mockDb.cameraViewers, viewer.tenantId)
        .filter(
          (row) => mine.includes(row.staffProfileId) && row.endedAt === null && row.to >= today,
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id))
        .map((row) => {
          const stop = stopOf(row, new Date());
          return {
            id: row.id,
            campusName: mockDb.campuses.find((campus) => campus.id === row.campusId)?.name,
            chosenByName: nameOf(row.chosenByStaffProfileId),
            weekdays: row.weekdays,
            startTime: row.startTime,
            endTime: row.endTime,
            from: row.from,
            to: row.to,
            state: stop === null ? "now" : states[stop],
            cameras: mockDb.cameras
              .filter((camera) => row.cameraIds.includes(camera.id) && inUse(camera.id))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(({ id, name, placeKind }) => ({ id, name, placeKind })),
          };
        }),
    });
  }),
  get("/camera-viewings", { module: "M92", permission: LOG }, (ctx) => {
    endWhatNoLongerStands(ctx.viewer);
    return list(
      ctx,
      ofTenant(mockDb.cameraViewings, ctx.viewer.tenantId)
        .filter((row) => allowedAt(ctx.viewer, LOG, row.institutionId, row.campusId))
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || a.id.localeCompare(b.id))
        .map((row) => ({
          ...row,
          staffName: nameOf(row.staffProfileId),
          cameraName: cameraName(row.cameraId),
        })),
      pageSchema(CameraViewingEntrySchema),
    );
  }),
  onlineWrite(
    "post",
    "/camera-viewings",
    { ...MINE, action: "m92.camera.watch" },
    ({ viewer, now, input }) => {
      const { cameraId } = input(CameraViewingInputSchema);
      const mine = profilesOf(viewer);
      const choice = ofTenant(mockDb.cameraViewers, viewer.tenantId).find(
        (row) =>
          mine.includes(row.staffProfileId) &&
          row.cameraIds.includes(cameraId) &&
          stopOf(row, new Date(now)) === null,
      );
      if (!choice || !inUse(cameraId)) throw new ApiFailure("forbidden");
      const row = CameraViewingSchema.parse({
        id: newId("cvg"),
        tenantId: viewer.tenantId,
        institutionId: choice.institutionId,
        campusId: choice.campusId,
        cameraId,
        viewerId: choice.id,
        staffProfileId: choice.staffProfileId,
        startedAt: now,
        connectedAt: null,
        endedAt: null,
        endReason: null,
      });
      return {
        row,
        status: 201,
        targetType: "cameraViewing",
        fields: ["cameraId", "viewerId"],
        apply: () => {
          // One view at a time for each person.
          for (const open of mockDb.cameraViewings)
            if (mine.includes(open.staffProfileId)) end(open, "closed");
          mockDb.cameraViewings.push(row);
        },
      };
    },
  ),
  writeRoute("post", "/camera-viewings/:id/connect", MINE, async (ctx) => {
    const body = CameraConnectInputSchema.safeParse(await ctx.request.json().catch(() => null));
    if (!body.success) return apiError(422, "invalid_request");
    const row = own(ctx);
    const late = Date.parse(row.startedAt) < Date.now() - CONNECT_WITHIN_MS;
    if (row.endedAt !== null || row.connectedAt !== null || late) throw new ApiFailure("conflict");
    const answer = await demoPicture(row.id, body.data.offer);
    if (own(ctx).endedAt !== null) throw new ApiFailure("conflict");
    if (answer === null) end(row, "lost");
    else {
      signsOfLife().set(row.id, Date.now());
      const connectedAt = new Date().toISOString();
      mockDb.cameraViewings = replaceRow(mockDb.cameraViewings, { ...row, connectedAt });
    }
    return ok(CameraConnectSchema, { answer, problem: answer === null ? "no_picture" : null });
  }),
  writeRoute("post", "/camera-viewings/:id/seen", MINE, async (ctx) => {
    const row = own(ctx);
    if (row.endedAt === null) signsOfLife().set(row.id, Date.now());
    return ok(CameraViewingSchema, row);
  }),
  writeRoute("post", "/camera-viewings/:id/close", MINE, async (ctx) =>
    ok(CameraViewingSchema, end(own(ctx), "closed")),
  ),
];
