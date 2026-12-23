import {
  ESG_ACTIVITY_CATEGORY,
  ESG_CATEGORY_UNIT,
  EsgEmissionFactorSchema,
  EsgFactorInputSchema,
  EsgRecordInputSchema,
  EsgResourceRecordSchema,
  type EsgActivity,
} from "@nexus/contracts";
import { ApiFailure, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { found } from "./route";
import { newId } from "./write";

/** M81 entering usage and own emission factors (NEX-772, D278). Totals only: no row names a person. */
export const MANAGE = { module: "M81", permission: "m81.sustainability.manage" } as const;

const unitOf = (activity: EsgActivity) => ESG_CATEGORY_UNIT[ESG_ACTIVITY_CATEGORY[activity]];

const dayBefore = (day: string) =>
  new Date(Date.parse(day) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** The institution is the viewer's own, or the request is refused without saying whose it is. */
export function checkInstitution(viewer: Viewer, institutionId: string): void {
  const own = mockDb.institutions.some(
    (row) => row.id === institutionId && row.tenantId === viewer.tenantId,
  );
  if (!own)
    throw new ApiFailure("invalid_request", [{ path: "institutionId", message: "Invalid value" }]);
}

/** Numbers exist only for days that are over or running. */
export function checkPast(viewer: Viewer, periodEnd: string): void {
  if (periodEnd > tenantDate(viewer.tenantId)) {
    throw new ApiFailure("invalid_request", [{ path: "periodEnd", message: "Invalid value" }]);
  }
}

export const m81WriteHandlers = [
  onlineWrite("post", "/esg-resource-records", MANAGE, ({ viewer, staffId, now, input }) => {
    const values = input(EsgRecordInputSchema);
    checkInstitution(viewer, values.institutionId);
    checkPast(viewer, values.periodEnd);
    const twice = mockDb.esgRecords.some(
      (old) =>
        old.institutionId === values.institutionId &&
        old.activity === values.activity &&
        old.periodStart <= values.periodEnd &&
        old.periodEnd >= values.periodStart,
    );
    if (twice) throw new ApiFailure("conflict");
    const row = EsgResourceRecordSchema.parse({
      ...values,
      id: newId("esg-record"),
      tenantId: viewer.tenantId,
      facilityId: null,
      category: ESG_ACTIVITY_CATEGORY[values.activity],
      unit: unitOf(values.activity),
      source: "manual",
      meterId: null,
      recordedByStaffProfileId: staffId,
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "esgResourceRecord",
      fields: Object.keys(values),
      apply: () => {
        mockDb.esgRecords.push(row);
      },
    };
  }),
  onlineWrite("delete", "/esg-resource-records/:id", MANAGE, ({ viewer, id }) => {
    const row = ownRow(mockDb.esgRecords, viewer, id);
    if (row.source === "meter") throw new ApiFailure("conflict");
    return {
      row,
      targetType: "esgResourceRecord",
      fields: ["removed"],
      apply: () => {
        mockDb.esgRecords = mockDb.esgRecords.filter((old) => old.id !== id);
      },
    };
  }),
  onlineWrite("post", "/esg-emission-factors", MANAGE, ({ viewer, now, input }) => {
    const values = input(EsgFactorInputSchema);
    const own = mockDb.esgFactors.filter(
      (old) => old.tenantId === viewer.tenantId && old.activity === values.activity,
    );
    // Only the newest factor is open; a new one must start after every earlier one did.
    if (own.some((old) => old.validFrom >= values.validFrom)) throw new ApiFailure("conflict");
    const open = own.find((old) => old.validTo === null || old.validTo >= values.validFrom);
    const row = EsgEmissionFactorSchema.parse({
      ...values,
      id: newId("esg-factor"),
      tenantId: viewer.tenantId,
      unit: unitOf(values.activity),
      validTo: null,
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "esgEmissionFactor",
      fields: Object.keys(values),
      apply: () => {
        if (open) {
          const ended = { ...open, validTo: dayBefore(values.validFrom) };
          mockDb.esgFactors = replaceRow(mockDb.esgFactors, ended);
        }
        mockDb.esgFactors.push(row);
      },
    };
  }),
  onlineWrite("delete", "/esg-emission-factors/:id", MANAGE, ({ viewer, id }) => {
    // A platform factor has no tenant: it is found by nobody here.
    const row = found(
      mockDb.esgFactors.find((old) => old.id === id && old.tenantId === viewer.tenantId),
    );
    const used = mockDb.esgReports.some((report) =>
      report.lines.some((line) => line.factorId === id),
    );
    if (used || row.validTo !== null) throw new ApiFailure("conflict");
    return {
      row,
      targetType: "esgEmissionFactor",
      fields: ["removed"],
      apply: () => {
        const last = dayBefore(row.validFrom);
        mockDb.esgFactors = mockDb.esgFactors
          .filter((old) => old.id !== id)
          .map((old) =>
            old.tenantId === row.tenantId && old.activity === row.activity && old.validTo === last
              ? { ...old, validTo: null }
              : old,
          );
      },
    };
  }),
];
