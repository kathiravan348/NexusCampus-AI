import type { FamilyPaper, Learner, FamilyPaperInput } from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { own } from "./m15Writes";

export function familyPaper(
  v: Viewer,
  learner: Learner,
  kind: FamilyPaperInput["kind"],
): FamilyPaper {
  const child = own(db.people, v, learner.personId);
  if (
    learner.retentionState !== "active" ||
    child.retentionState !== "active" ||
    !["enrolled", "on_leave"].includes(learner.status)
  )
    throw new ApiFailure("not_found");
  const asOf = tenantDate(v.tenantId);
  const links = ofTenant(db.guardianRelationships, v.tenantId)
    .filter((r) => r.learnerPersonId === child.id)
    .sort((a, b) => a.contactPriority - b.contactPriority || a.id.localeCompare(b.id))
    .map((r) => ({
      ...r,
      adult: own(db.people, v, r.guardianPersonId),
      current: r.effectiveFrom <= asOf && (!r.effectiveTo || r.effectiveTo >= asOf),
    }));
  const blocked = new Set(
    links.filter((l) => l.pickupRight === "court_restricted").map((l) => l.guardianPersonId),
  );
  const denied = new Set(
    links
      .filter(
        (l) => blocked.has(l.guardianPersonId) || (l.current && l.pickupRight === "not_allowed"),
      )
      .map((l) => l.adult.phone)
      .filter(Boolean),
  );
  const rows: FamilyPaper["rows"] = [];
  for (const l of links) {
    const { legalName: name, phone } = l.adult;
    if (
      !l.current ||
      l.adult.isMinor ||
      l.adult.retentionState !== "active" ||
      blocked.has(l.guardianPersonId)
    )
      continue;
    if (kind === "contacts" && phone) rows.push({ name, phone });
    if (
      kind === "cards" &&
      l.pickupRight === "allowed" &&
      l.parentalResponsibility &&
      !denied.has(phone)
    )
      rows.push({ name, phone: null });
  }
  if (kind === "cards") {
    for (const p of ofTenant(db.authorisedPickups, v.tenantId)) {
      if (
        p.learnerPersonId === child.id &&
        !denied.has(p.phone) &&
        p.validFrom <= asOf &&
        (!p.validTo || p.validTo >= asOf)
      )
        rows.push({ name: p.name, phone: null });
    }
  }
  return { learner: child.legalName, asOf, rows };
}
