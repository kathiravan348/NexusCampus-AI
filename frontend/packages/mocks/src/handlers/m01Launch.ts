import type { InstitutionLaunch, LaunchStepKey } from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";

/** The steps in order, and those that need a record before they are signed, as `m01/launch.py`. */
const STEPS: readonly LaunchStepKey[] = ["imports", "training", "firstRollCall", "firstBilling"];
const NEEDS_RECORD: readonly LaunchStepKey[] = ["firstRollCall", "firstBilling"];

function countOf(step: LaunchStepKey, tenantId: string, institutionId: string): number | null {
  if (step === "training") return null;
  if (step === "imports") {
    return ofTenant(mockDb.importJobs, tenantId).filter((row) => row.status === "completed").length;
  }
  if (step === "firstRollCall") {
    return mockDb.attendanceSessions.filter(
      (row) => row.institutionId === institutionId && row.status !== "open",
    ).length;
  }
  const learners = new Set(
    mockDb.learners.filter((row) => row.institutionId === institutionId).map((row) => row.id),
  );
  return mockDb.feeInvoices.filter((row) => learners.has(row.learnerId) && row.status !== "void")
    .length;
}

export function launchOf({ tenantId }: Viewer, institutionId: string): InstitutionLaunch {
  const signed = mockDb.launchSignoffs[institutionId] ?? {};
  return {
    institutionId,
    steps: STEPS.map((key) => ({
      key,
      count: countOf(key, tenantId, institutionId),
      signedOn: signed[key] ?? null,
    })),
  };
}

/** Signs a step today or takes it back; false when nothing changes. */
export function signLaunch(
  viewer: Viewer,
  institutionId: string,
  key: LaunchStepKey,
  signed: boolean,
): boolean {
  const now = launchOf(viewer, institutionId).steps.find((row) => row.key === key)!;
  if (signed === (now.signedOn !== null)) return false;
  const days = { ...mockDb.launchSignoffs[institutionId] };
  if (signed) {
    if (NEEDS_RECORD.includes(key) && !now.count) {
      throw new ApiFailure("conflict", [{ path: "count", message: "None" }]);
    }
    days[key] = tenantDate(viewer.tenantId);
  } else {
    delete days[key];
  }
  mockDb.launchSignoffs[institutionId] = days;
  return true;
}
