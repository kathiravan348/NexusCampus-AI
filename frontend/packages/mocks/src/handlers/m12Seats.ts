import { ofTenant, tenantDate } from "../context";
import { mockDb as db } from "../db";
export function reservations(tenantId: string, group: string, except?: string) {
  const today = tenantDate(tenantId);
  const enrolled = new Set(
    ofTenant(db.applications, tenantId)
      .filter((a) => a.status === "enrolled")
      .map((a) => a.id),
  );
  return ofTenant(db.admissionOffers, tenantId).filter(
    (r) =>
      r.id !== except &&
      r.classGroupId === group &&
      !enrolled.has(r.applicationId) &&
      (r.status === "accepted" || (r.status === "open" && r.expiresOn >= today)),
  ).length;
}
