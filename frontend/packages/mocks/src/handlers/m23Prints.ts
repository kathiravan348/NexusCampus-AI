import {
  DocumentPrintInputSchema,
  DocumentPrintSchema,
  IdCardPrintInputSchema,
  IdCardPrintSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer, tenantDate } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { familyLearnerIds } from "./m18";
import { activeStaffId, clash } from "./m18Setup";
import { ISSUE, LEARNER_READ } from "./m23Issue";
import { found } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";

const READ = "m23.documents.read";
const today = (tenantId: string) => tenantDate(tenantId);

function nameOf(personId: string) {
  const person = found(db.people.find((row) => row.id === personId));
  return person.preferredName ?? person.legalName;
}

function placeOf(viewer: Viewer, institutionId: string, campusId: string | null, right: string) {
  for (const permission of [ISSUE, right]) {
    if (!allowedAt(viewer, permission, institutionId, campusId)) throw new ApiFailure("not_found");
  }
  return {
    institutionName: found(db.institutions.find((row) => row.id === institutionId)).name,
    campusName: db.campuses.find((row) => row.id === campusId)?.name ?? null,
  };
}

/** Learners who are in the class now. */
function classLearners(viewer: Viewer, classGroupId: string) {
  const group = found(
    ofTenant(db.classGroups, viewer.tenantId).find((row) => row.id === classGroupId),
  );
  if (!allowedAt(viewer, ISSUE, group.institutionId, group.campusId)) {
    throw new ApiFailure("not_found");
  }
  const here = db.enrolments.filter(
    (row) =>
      row.classGroupId === group.id &&
      row.status === "active" &&
      row.effectiveFrom <= today(viewer.tenantId) &&
      db.learners.some((learner) => learner.id === row.learnerId && learner.leftOn === null),
  );
  const ids = [...new Set(here.map((row) => row.learnerId))];
  if (ids.length === 0 || ids.length > 100) clash("classGroupId", "One to 100 learners");
  return ids;
}

function learnerCard(viewer: Viewer, id: string) {
  const learner = found(ofTenant(db.learners, viewer.tenantId).find((row) => row.id === id));
  const place = placeOf(viewer, learner.institutionId, learner.campusId, LEARNER_READ);
  const later = (row: { effectiveFrom: string }) =>
    Number(row.effectiveFrom > today(viewer.tenantId));
  const [placement] = db.enrolments
    .filter((row) => row.learnerId === id && row.status === "active")
    .sort((a, b) => later(a) - later(b) || b.effectiveFrom.localeCompare(a.effectiveFrom));
  const group = db.classGroups.find((row) => row.id === placement?.classGroupId);
  const year = db.calendars.find((row) => row.id === placement?.academicYearId);
  return {
    id,
    name: nameOf(learner.personId),
    number: learner.learnerNumber,
    detail: group?.name ?? null,
    ...place,
    validUntil: learner.leftOn ?? year?.endsOn ?? null,
  };
}

function staffCard(viewer: Viewer, id: string) {
  const profile = found(
    ofTenant(db.roleProfiles, viewer.tenantId).find(
      (row) => row.id === id && row.kind === "staff" && row.status === "active",
    ),
  );
  const place = placeOf(viewer, profile.institutionId, profile.campusId, "m47.staff.read");
  const job = db.staffEmployments.find((row) => row.staffProfileId === id);
  if (job?.status === "left") throw new ApiFailure("not_found");
  const ends = [profile.effectiveTo, job?.endDate].filter((day) => !!day).sort();
  return {
    id,
    name: nameOf(profile.personId),
    number: job?.employeeNumber ?? null,
    detail: db.positions.find((row) => row.id === job?.positionId)?.title ?? null,
    ...place,
    validUntil: ends[0] ?? null,
  };
}

/** Certificates and ID cards on paper (NEX-814), as `m22/document_prints.py`. */
export const m23PrintHandlers = [
  writeRoute(
    "post",
    "/issued-document-prints",
    { module: "M23", permission: null },
    async ({ viewer, request }) => {
      const { documentId } = await readBody(request, DocumentPrintInputSchema);
      const family = viewer.permissions.has(READ) ? null : familyLearnerIds(viewer);
      const document = found(
        ofTenant(db.issuedDocuments, viewer.tenantId).find((row) => row.id === documentId),
      );
      const learner = db.learners.find((row) => row.id === document.learnerId);
      if (family !== null) {
        if (!learner || !family.has(learner.id)) throw new ApiFailure("not_found");
      } else if (learner) {
        for (const right of [READ, LEARNER_READ]) {
          if (!allowedAt(viewer, right, learner.institutionId, learner.campusId)) {
            throw new ApiFailure("not_found");
          }
        }
      }
      const facts = db.certificateContents.find((row) => row.documentId === documentId);
      if (document.revoked || !facts) clash("documentId", "Revoked, or not made here");
      await appendAudit(viewer, {
        module: "M23",
        action: "m23.issuedDocument.printed",
        targetType: "issuedDocument",
        targetId: documentId,
        fields: ["content"],
      });
      const { id, kind, number, issuedOn, verificationCode } = document;
      const { content } = facts;
      return json(
        DocumentPrintSchema.parse({ id, kind, number, issuedOn, verificationCode, content }),
      );
    },
  ),
  writeRoute(
    "post",
    "/id-card-prints",
    { module: "M23", permission: ISSUE },
    async ({ viewer, request }) => {
      const { kind, ids, classGroupId } = await readBody(request, IdCardPrintInputSchema);
      activeStaffId(viewer);
      const chosen =
        classGroupId === null ? [...new Set(ids)] : classLearners(viewer, classGroupId);
      const cards = chosen.map((id) => (kind === "learner" ? learnerCard : staffCard)(viewer, id));
      const wrong = cards.some(
        (card) =>
          (card.validUntil !== null && card.validUntil < today(viewer.tenantId)) ||
          (kind === "learner" && card.detail === null),
      );
      if (wrong) clash("ids", "Only learners with a class and staff who work here now");
      for (const targetId of chosen) {
        await appendAudit(viewer, {
          module: "M23",
          action: "m23.idCard.printed",
          targetType: kind === "learner" ? "learner" : "roleProfile",
          targetId,
          fields: ["name", "number", "detail"],
        });
      }
      return json(IdCardPrintSchema.parse({ cards }));
    },
  ),
];
