import { ImportComparisonSchema, type ImportClassTotals } from "@nexus/contracts";
import { ApiFailure, entitled, ofTenant } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { get, ok, param } from "./route";

const IMPORT = "m09.import.manage";

/** Class sizes and open balances to compare with the old system (NEX-809), as `m09/comparison.py`. */
export const comparisonHandler = get(
  "/import-comparison",
  { module: "M09", permission: IMPORT },
  ({ viewer, url }) => {
    const mine = <T extends { readonly tenantId: string }>(rows: readonly T[]) =>
      ofTenant(rows, viewer.tenantId);
    const profile = mine(mockDb.roleProfiles).find(
      (row) => row.personId === viewer.personId && row.kind === "staff" && row.status === "active",
    );
    if (!profile) throw new ApiFailure("forbidden");
    const yearId = param(url, "academicYearId");
    if (!yearId) throw new ApiFailure("invalid_request");
    const { institutionId } = profile;
    const year = mine(mockDb.calendars).find((row) => row.id === yearId);
    if (year?.institutionId !== institutionId) throw new ApiFailure("not_found");

    const here = (row: { readonly institutionId: string; readonly campusId: string | null }) =>
      row.institutionId === institutionId && allowedAt(viewer, IMPORT, institutionId, row.campusId);
    const groups = mine(mockDb.classGroups)
      .filter((row) => row.academicYearId === yearId && here(row))
      .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.id < b.id ? -1 : 1));
    const inClass = new Map(
      groups.map((group) => [
        group.id,
        new Set(
          mine(mockDb.enrolments)
            .filter((row) => row.classGroupId === group.id && row.status === "active")
            .map((row) => row.learnerId),
        ),
      ]),
    );
    const learners = mine(mockDb.learners).filter(here);
    // A learner in two classes counts in both, but what the learner owes counts once: in the first one.
    const firstOf = new Map(
      learners.map((row) => [
        row.id,
        groups.find((group) => inClass.get(group.id)!.has(row.id))?.id ?? null,
      ]),
    );
    const balancesShown =
      entitled(viewer.tenantId, "M18") && allowedAt(viewer, "m18.fees.read", institutionId, null);
    const balancesOf = (classId: string | null) => {
      const sums = new Map<string, number>();
      for (const row of balancesShown ? mine(mockDb.feeInvoices) : []) {
        const open = row.status === "issued" || row.status === "part_paid";
        if (!open || firstOf.get(row.learnerId) !== classId) continue;
        sums.set(row.currency, (sums.get(row.currency) ?? 0) + row.total - row.paid);
      }
      return [...sums].sort().map(([currency, amount]) => ({ currency, amount }));
    };
    const classes: ImportClassTotals[] = groups.map((group) => ({
      classGroupId: group.id,
      code: group.code,
      name: group.name,
      learners: inClass.get(group.id)!.size,
      balances: balancesOf(group.id),
    }));
    const without = learners.filter(
      (row) =>
        (row.status === "enrolled" || row.status === "on_leave") && firstOf.get(row.id) === null,
    ).length;
    const rest = balancesOf(null);
    if (without > 0 || rest.length > 0) {
      classes.push({
        classGroupId: null,
        code: null,
        name: null,
        learners: without,
        balances: rest,
      });
    }
    return ok(ImportComparisonSchema, { academicYearId: yearId, balancesShown, classes });
  },
);
