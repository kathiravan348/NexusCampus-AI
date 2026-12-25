import { PlacementInputSchema, type Learner, type RoleProfile } from "@nexus/contracts";
import { ApiFailure, tenantDate, entitled } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { checkNumber, enrolmentOf, matchesOf, storeEnrolment } from "./m13WritesShared";
import { own, upsert, invalid } from "./m15Writes";
import { writeRoute, readBody, newId, appendAudit, json } from "./write";

const permission = "m12.admissions.manage";
export const placementRoute = writeRoute(
  "post",
  "/applications/:id/placement",
  { module: "M12", permission },
  async ({ viewer: v, params, request }) => {
    const data = await readBody(request, PlacementInputSchema);
    const app = own(db.applications, v, params["id"]);
    const { tenantId, institutionId } = app;
    const offer = own(db.admissionOffers, v, data.offerId);
    const group = own(db.classGroups, v, data.classGroupId);
    const original = app.enquiryId ? own(db.enquiries, v, app.enquiryId).campusId : null;
    const campusId = group.campusId ?? original;
    if (
      offer.applicationId !== app.id ||
      offer.classGroupId !== group.id ||
      group.institutionId !== institutionId ||
      group.programId !== app.programId ||
      group.academicYearId !== app.academicYearId ||
      !allowedAt(v, permission, institutionId, original) ||
      !allowedAt(v, permission, institutionId, campusId)
    )
      throw new ApiFailure("not_found");
    if (
      offer.status !== "accepted" ||
      !["accepted", "enrolled"].includes(app.status) ||
      (data.action === "enrol" && app.status !== "accepted")
    )
      throw new ApiFailure("conflict");
    if (data.action === "enrol" || app.status === "enrolled") {
      if (!entitled(tenantId, "M13")) throw new ApiFailure("module_disabled");
      if (!allowedAt(v, "m13.learner.manage", institutionId, campusId))
        throw new ApiFailure("not_found");
    }
    const now = new Date().toISOString();
    if (data.action === "enrol") {
      const person = own(db.people, v, app.applicantPersonId);
      if (
        !person.dateOfBirth ||
        person.retentionState !== "active" ||
        matchesOf(v, { legalName: person.legalName, dateOfBirth: person.dateOfBirth }).length
      )
        throw new ApiFailure("conflict");
      if (data.effectiveFrom < person.dateOfBirth) invalid("effectiveFrom", "Before birth");
      checkNumber(institutionId, data.learnerNumber);
      const stamps = { tenantId, createdAt: now, updatedAt: now };
      const profile: RoleProfile = {
        id: newId("rp"),
        personId: person.id,
        institutionId: institutionId,
        campusId: campusId,
        kind: "learner",
        academicYearId: null,
        effectiveFrom: data.effectiveFrom,
        effectiveTo: null,
        status: "active",
        ...stamps,
      };
      const learner: Learner = {
        id: newId("lrn"),
        institutionId: institutionId,
        campusId: campusId,
        personId: person.id,
        roleProfileId: profile.id,
        learnerNumber: data.learnerNumber,
        admissionDate: data.effectiveFrom,
        status: "enrolled",
        leftOn: null,
        healthFlags: [],
        customFields: {},
        retentionState: "active",
        ...stamps,
      };

      const entry = enrolmentOf(
        v,
        learner,
        { classGroupId: group.id, effectiveFrom: data.effectiveFrom, rollNumber: null },
        "",
        offer.id,
      );
      db.roleProfiles = upsert(db.roleProfiles, profile);
      db.learners = upsert(db.learners, learner);
      db.placementLinks.set(app.id, entry.id);
      db.applications = upsert(db.applications, { ...app, status: "enrolled", updatedAt: now });
      await storeEnrolment(v, entry);
    } else {
      if (app.status === "enrolled") {
        const entry = db.enrolments.find(
          (e) => e.tenantId === tenantId && e.id === db.placementLinks.get(app.id),
        );
        if (!entry || entry.status !== "active" || entry.classGroupId !== group.id)
          throw new ApiFailure("conflict");
        const learner = own(db.learners, v, entry.learnerId);
        if (
          learner.personId !== app.applicantPersonId ||
          !allowedAt(v, "m13.learner.manage", institutionId, learner.campusId)
        )
          throw new ApiFailure("not_found");
        const end = [entry.effectiveFrom, tenantDate(tenantId)].sort()[1]!;
        if (
          !db.enrolments.some(
            (e) => e.learnerId === learner.id && e.status === "active" && e.id !== entry.id,
          )
        ) {
          const profile = own(db.roleProfiles, v, learner.roleProfileId);
          db.roleProfiles = upsert(db.roleProfiles, {
            ...profile,
            status: "inactive",
            effectiveTo: end,
            updatedAt: now,
          });
          db.learners = upsert(db.learners, {
            ...learner,
            status: "withdrawn",
            leftOn: end,
            updatedAt: now,
          });
        }
        db.enrolments = upsert(db.enrolments, {
          ...entry,
          status: "withdrawn",
          effectiveTo: end,
          updatedAt: now,
        });
      }
      db.applications = upsert(db.applications, {
        ...app,
        status: "withdrawn",
        decidedAt: null,
        updatedAt: now,
      });
      db.admissionOffers = upsert(db.admissionOffers, {
        ...offer,
        status: "revoked",
        respondedAt: null,
      });
    }
    await appendAudit(v, {
      module: "M12",
      action: "m12.placement." + data.action,
      targetType: "application",
      targetId: app.id,
      fields: Object.keys(data),
    });
    return json({ id: app.id }, 200);
  },
);
