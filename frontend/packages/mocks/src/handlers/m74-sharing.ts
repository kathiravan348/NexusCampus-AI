import {
  ReportAudienceSchema,
  ReportDefinitionSchema,
  ReportScheduleInputSchema,
  ReportScheduleSchema,
  ReportSharingInputSchema,
  type ReportAudience,
  type ReportDefinition,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { scopeOf } from "./m74";
import { ownReport } from "./m74-writes";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { found, get, ok } from "./route";
import { nextRunAt } from "./schedule-time";
import { newId } from "./write";

/** M74 sharing and schedules (NEX-778, D266). Sharing opens a report, never its data. */
const REPORTS = { module: "M74", permission: "m74.reports.manage" } as const;
const SCHEDULES = { module: "M74", permission: "m74.schedules.manage" } as const;
const AUDIENCE = {
  module: "M74",
  permission: [REPORTS.permission, SCHEDULES.permission, "m74.dashboards.manage"],
} as const;

/** Roles that may read reports and staff who work here today: names and ids only. */
export function audienceOf({ tenantId }: Viewer): ReportAudience {
  const today = tenantDate(tenantId);
  const names = new Map(
    ofTenant(mockDb.people, tenantId).map((person) => [person.id, person.legalName]),
  );
  return {
    roles: ofTenant(mockDb.roles, tenantId)
      .filter((role) => role.permissions.includes("m74.reports.read"))
      .map(({ id, name }) => ({ id, name })),
    staff: ofTenant(mockDb.roleProfiles, tenantId)
      .filter(
        (row) =>
          row.kind === "staff" &&
          row.status === "active" &&
          row.effectiveFrom <= today &&
          (row.effectiveTo === null || row.effectiveTo >= today),
      )
      .flatMap(({ id, personId }) => {
        const name = names.get(personId);
        return name === undefined ? [] : [{ id, name }];
      }),
  };
}

/** Input for sharing with roles that may read reports. Which role is wrong is not said. */
export function sharingInputFor(viewer: Viewer) {
  const roles = new Set(audienceOf(viewer).roles.map(({ id }) => id));
  return ReportSharingInputSchema.refine(
    ({ sharedRoleIds }) => sharedRoleIds.every((id) => roles.has(id)),
    { path: ["sharedRoleIds"] },
  );
}

/** Input for a schedule: staff of this institution only; a private report goes to its owner only. */
function scheduleInputFor(viewer: Viewer, only: string | null) {
  const { reports } = scopeOf(viewer);
  const staff = new Set(audienceOf(viewer).staff.map(({ id }) => id));
  const reportOf = (id: string): ReportDefinition | undefined =>
    reports.find((row) => row.id === id && (only === null || id === only));
  return ReportScheduleInputSchema.refine(({ reportId }) => reportOf(reportId) !== undefined, {
    path: ["reportId"],
  }).refine(
    ({ reportId, recipientStaffProfileIds }) => {
      const report = reportOf(reportId);
      return recipientStaffProfileIds.every(
        (id) =>
          staff.has(id) && (report?.visibility !== "private" || id === report.ownerStaffProfileId),
      );
    },
    { path: ["recipientStaffProfileIds"] },
  );
}

/** A schedule of a report the viewer may open; any other is 404. */
function openSchedule(viewer: Viewer, id: string) {
  const row = ownRow(mockDb.reportSchedules, viewer, id);
  return found(scopeOf(viewer).reportIds.has(row.reportId) ? row : undefined);
}

export const m74SharingHandlers = [
  get("/report-audience", AUDIENCE, ({ viewer }) => ok(ReportAudienceSchema, audienceOf(viewer))),
  onlineWrite("post", "/report-definitions/:id/sharing", REPORTS, (ctx) => {
    const old = ownReport(ctx.viewer, ctx.id);
    const { sharedRoleIds } = ctx.input(sharingInputFor(ctx.viewer));
    const visibility = sharedRoleIds.length > 0 ? "shared" : "private";
    const sentToOthers = ofTenant(mockDb.reportSchedules, ctx.viewer.tenantId).some(
      (row) =>
        row.reportId === old.id &&
        row.recipientStaffProfileIds.some((id) => id !== old.ownerStaffProfileId),
    );
    if (visibility === "private" && sentToOthers) throw new ApiFailure("conflict");
    const row = ReportDefinitionSchema.parse({
      ...old,
      visibility,
      sharedRoleIds,
      updatedAt: ctx.now,
    });
    return {
      row,
      targetType: "report",
      fields: ["visibility", "sharedRoleIds", "updatedAt"],
      apply: () => {
        mockDb.reportDefinitions = replaceRow(mockDb.reportDefinitions, row);
      },
    };
  }),
  onlineWrite("post", "/report-schedules", SCHEDULES, (ctx) => {
    const input = ctx.input(scheduleInputFor(ctx.viewer, null));
    const row = ReportScheduleSchema.parse({
      ...input,
      id: newId("report-schedule"),
      tenantId: ctx.viewer.tenantId,
      active: true,
      nextRunAt: nextRunAt(input, ctx.now),
      createdByStaffProfileId: ctx.staffId,
      createdAt: ctx.now,
    });
    return {
      row,
      targetType: "reportSchedule",
      fields: Object.keys(row),
      status: 201,
      apply: () => {
        mockDb.reportSchedules = [...mockDb.reportSchedules, row];
      },
    };
  }),
  onlineWrite("patch", "/report-schedules/:id", SCHEDULES, (ctx) => {
    const old = openSchedule(ctx.viewer, ctx.id);
    const input = ctx.input(scheduleInputFor(ctx.viewer, old.reportId));
    const row = ReportScheduleSchema.parse({
      ...old,
      ...input,
      nextRunAt: old.active ? nextRunAt(input, ctx.now) : null,
    });
    return {
      row,
      targetType: "reportSchedule",
      fields: [...Object.keys(input), "nextRunAt"],
      apply: () => {
        mockDb.reportSchedules = replaceRow(mockDb.reportSchedules, row);
      },
    };
  }),
  onlineWrite("delete", "/report-schedules/:id", SCHEDULES, (ctx) => {
    const row = openSchedule(ctx.viewer, ctx.id);
    return {
      row,
      targetType: "reportSchedule",
      fields: ["removed"],
      apply: () => {
        mockDb.reportSchedules = mockDb.reportSchedules.filter((old) => old.id !== row.id);
      },
    };
  }),
];
