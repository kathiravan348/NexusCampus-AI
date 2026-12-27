import {
  CameraClassroomRuleInputSchema,
  CameraClassroomRuleSchema,
  CameraNoticeSchema,
  CameraPlaceKindSchema,
  CameraViewerChoicesSchema,
  CameraViewerEntrySchema,
  CameraViewerInputSchema,
  CameraViewerSchema,
  pageSchema,
  type CameraViewer,
  type CameraViewerEntry,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { BadBody, onlineWrite, ownRow, replaceRow } from "./online-write";
import { get, list, ok } from "./route";
import { inForce, watchers, type Watcher } from "./m92-watchers";
import { newId } from "./write";

/** M92 who may watch (NEX-868, D349), as the backend's `m92/viewers.py`: roles only say who can be chosen. */
const CHOOSE = "m92.viewers.manage";
const CHANGE = { module: "M92", permission: CHOOSE } as const;

export const isClassroom = (id: string) =>
  mockDb.cameras.some((row) => row.id === id && row.placeKind === "classroom");
export const may = (who: Watcher | undefined, campusId: string, cameraIds: readonly string[]) =>
  who !== undefined &&
  cameraIds.every((id) => (isClassroom(id) ? who.classrooms : who.campuses).includes(campusId));

export function nameOf(profileId: string): string {
  const profile = mockDb.roleProfiles.find((row) => row.id === profileId);
  return mockDb.people.find((row) => row.id === profile?.personId)?.legalName ?? profileId;
}

const entry = (row: CameraViewer): CameraViewerEntry => ({
  ...row,
  staffName: nameOf(row.staffProfileId),
  chosenByName: nameOf(row.chosenByStaffProfileId),
  qualifies: may(watchers(row.tenantId).get(row.staffProfileId), row.campusId, row.cameraIds),
});

const here = (viewer: Viewer) =>
  ofTenant(mockDb.cameraViewers, viewer.tenantId).filter((row) =>
    allowedAt(viewer, CHOOSE, row.institutionId, row.campusId),
  );
export const openRule = (institutionId: string) =>
  mockDb.cameraClassroomRules.find(
    (row) => row.institutionId === institutionId && row.endedAt === null,
  );
const refused = (path: string) => new BadBody([path]);

export const m92ViewerHandlers = [
  get("/camera-viewers", CHANGE, (ctx) =>
    list(
      ctx,
      here(ctx.viewer)
        .sort(
          (a, b) =>
            Number(a.endedAt !== null) - Number(b.endedAt !== null) ||
            b.createdAt.localeCompare(a.createdAt),
        )
        .map(entry),
      pageSchema(CameraViewerEntrySchema),
    ),
  ),
  get("/camera-viewer-choices", CHANGE, ({ viewer }) => {
    const campuses = ofTenant(mockDb.campuses, viewer.tenantId).filter((row) =>
      allowedAt(viewer, CHOOSE, row.institutionId, row.id),
    );
    const ids = new Set<string>(campuses.map((row) => row.id));
    return ok(CameraViewerChoicesSchema, {
      institutions: ofTenant(mockDb.institutions, viewer.tenantId)
        .filter((row) => campuses.some((campus) => campus.institutionId === row.id))
        .map(({ id, name }) => {
          const rule = openRule(id) ?? null;
          return {
            id,
            name,
            rule,
            confirmedByName: rule && nameOf(rule.confirmedByStaffProfileId),
            mayChange: allowedAt(viewer, CHOOSE, id, null),
          };
        }),
      campuses: campuses.map(({ id, name, institutionId }) => ({ id, name, institutionId })),
      cameras: ofTenant(mockDb.cameras, viewer.tenantId)
        .filter((row) => ids.has(row.campusId))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(({ id, name, campusId, placeKind, active }) => ({
          id,
          name,
          campusId,
          placeKind,
          active,
        })),
      people: [...watchers(viewer.tenantId)]
        .filter(
          ([, who]) =>
            who.personId !== viewer.personId && who.campuses.some((campus) => ids.has(campus)),
        )
        .map(([staffProfileId, who]) => ({
          staffProfileId,
          name: who.name,
          campusIds: who.campuses.filter((campus) => ids.has(campus)),
          classroomCampusIds: who.classrooms.filter((campus) => ids.has(campus)),
        })),
    });
  }),
  onlineWrite("post", "/camera-viewers", CHANGE, ({ viewer, staffId, now, input }) => {
    const values = input(CameraViewerInputSchema);
    if (values.to < tenantDate(viewer.tenantId)) throw refused("to");
    const cameras = ofTenant(mockDb.cameras, viewer.tenantId).filter(
      (row) =>
        values.cameraIds.includes(row.id) &&
        row.active &&
        allowedAt(viewer, CHOOSE, row.institutionId, row.campusId),
    );
    const place = cameras[0];
    if (
      !place ||
      cameras.length !== values.cameraIds.length ||
      cameras.some((row) => row.campusId !== place.campusId)
    )
      throw refused("cameraIds");
    const who = watchers(viewer.tenantId).get(values.staffProfileId);
    if (who?.personId === viewer.personId || !may(who, place.campusId, values.cameraIds))
      throw refused("staffProfileId");
    if (values.cameraIds.some(isClassroom) && !openRule(place.institutionId))
      throw new ApiFailure("conflict");
    const row = CameraViewerSchema.parse({
      ...values,
      cameraIds: [...values.cameraIds].sort(),
      weekdays: [...values.weekdays].sort((a, b) => a - b),
      id: newId("camera-viewer"),
      tenantId: viewer.tenantId,
      institutionId: place.institutionId,
      campusId: place.campusId,
      chosenByStaffProfileId: staffId,
      createdAt: now,
      endedAt: null,
    });
    return {
      row,
      body: entry(row),
      status: 201,
      targetType: "cameraViewer",
      fields: ["staffProfileId", "cameraIds", "weekdays", "startTime", "endTime", "from", "to"],
      apply: () => mockDb.cameraViewers.push(row),
    };
  }),
  onlineWrite("post", "/camera-viewers/:id/end", CHANGE, ({ viewer, id, now }) => {
    const old = ownRow(here(viewer), viewer, id);
    if (old.endedAt !== null) throw new ApiFailure("conflict");
    const row = { ...old, endedAt: now };
    return {
      row,
      body: entry(row),
      targetType: "cameraViewer",
      fields: ["endedAt"],
      apply: () => {
        mockDb.cameraViewers = replaceRow(mockDb.cameraViewers, row);
      },
    };
  }),
  onlineWrite("post", "/camera-classroom-rules", CHANGE, ({ viewer, staffId, now, input }) => {
    const { institutionId, basis } = input(CameraClassroomRuleInputSchema);
    if (!allowedAt(viewer, CHOOSE, institutionId, null)) throw refused("institutionId");
    if (openRule(institutionId)) throw new ApiFailure("conflict");
    const row = CameraClassroomRuleSchema.parse({
      id: newId("camera-classroom-rule"),
      tenantId: viewer.tenantId,
      institutionId,
      basis,
      confirmedByStaffProfileId: staffId,
      confirmedAt: now,
      endedAt: null,
    });
    return {
      row,
      status: 201,
      targetType: "cameraClassroomRule",
      fields: ["institutionId", "basis", "rulesChecked", "peopleTold"],
      apply: () => mockDb.cameraClassroomRules.push(row),
    };
  }),
  onlineWrite("post", "/camera-classroom-rules/:id/end", CHANGE, ({ viewer, id, now }) => {
    const rules = mockDb.cameraClassroomRules.filter((row) =>
      allowedAt(viewer, CHOOSE, row.institutionId, null),
    );
    const old = ownRow(rules, viewer, id);
    if (old.endedAt !== null) throw new ApiFailure("conflict");
    const row = { ...old, endedAt: now };
    return {
      row,
      targetType: "cameraClassroomRule",
      fields: ["endedAt"],
      apply: () => {
        mockDb.cameraClassroomRules = replaceRow(mockDb.cameraClassroomRules, row);
        mockDb.cameraViewers = mockDb.cameraViewers.map((chosen) =>
          chosen.institutionId === row.institutionId &&
          chosen.endedAt === null &&
          chosen.cameraIds.some(isClassroom)
            ? { ...chosen, endedAt: now }
            : chosen,
        );
      },
    };
  }),
  get("/camera-notice", { module: "M92" }, ({ viewer }) => {
    const today = tenantDate(viewer.tenantId);
    const mine = ofTenant(mockDb.roleProfiles, viewer.tenantId).filter(
      (row) =>
        row.personId === viewer.personId &&
        row.status === "active" &&
        inForce(row.effectiveFrom, row.effectiveTo, today),
    );
    const used = mockDb.cameras.filter(
      (row) =>
        row.active && mockDb.cameraRecorders.some((rec) => rec.id === row.recorderId && rec.active),
    );
    return ok(CameraNoticeSchema, {
      campuses: ofTenant(mockDb.campuses, viewer.tenantId)
        .filter((campus) =>
          mine.some(
            (row) =>
              row.institutionId === campus.institutionId &&
              (row.campusId === null || row.campusId === campus.id),
          ),
        )
        .map((campus) => ({
          name: campus.name,
          places: CameraPlaceKindSchema.options.filter((kind) =>
            used.some((row) => row.campusId === campus.id && row.placeKind === kind),
          ),
        }))
        .filter((campus) => campus.places.length > 0),
    });
  }),
];
