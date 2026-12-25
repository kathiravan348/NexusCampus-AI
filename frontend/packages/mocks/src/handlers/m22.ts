import { ReportCardSchema, pageSchema } from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { familyLearnerIds, readLearnerFilter } from "./m18";
import { m22CardHandlers } from "./m22Cards";
import { m22MakeHandlers } from "./m22Make";
import { m22PrintHandler } from "./m22Prints";
import { get, list, param } from "./route";

const M = { module: "M22" } as const;
const READ = "m22.reports.read";

export const m22Handlers = [
  get("/report-cards", M, (ctx) => {
    const { viewer } = ctx;
    const family = viewer.permissions.has(READ) ? null : familyLearnerIds(viewer);
    const learnerId = readLearnerFilter(ctx, family);
    const groupId = family === null ? param(ctx.url, "classGroupId") : null;
    const group =
      groupId === null
        ? null
        : ofTenant(mockDb.classGroups, viewer.tenantId).find((row) => row.id === groupId);
    if (groupId !== null && !group) throw new ApiFailure("not_found");
    const members = group
      ? new Set(
          ofTenant(mockDb.enrolments, viewer.tenantId)
            .filter((row) => row.classGroupId === group.id)
            .map((row) => row.learnerId),
        )
      : null;
    const cards = ofTenant(mockDb.reportCards, viewer.tenantId).filter(
      (row) =>
        (family === null || (family.has(row.learnerId) && row.status === "published")) &&
        (!group || (row.academicYearId === group.academicYearId && members?.has(row.learnerId))) &&
        (learnerId === null || row.learnerId === learnerId),
    );
    return list(ctx, cards, pageSchema(ReportCardSchema));
  }),
  ...m22CardHandlers,
  ...m22MakeHandlers,
  m22PrintHandler,
];
