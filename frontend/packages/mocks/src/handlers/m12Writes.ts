import { ApplyInputSchema, DecisionInputSchema, type ApplicationStatus } from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { own, invalid, upsert } from "./m15Writes";
import { writeRoute, readBody, newId, appendAudit, json } from "./write";

const manager = { module: "M12", permission: "m12.admissions.manage" } as const;
function check(v: Viewer, institutionId: string, campusId: string | null) {
  if (!allowedAt(v, manager.permission, institutionId, campusId)) throw new ApiFailure("not_found");
}
function conflict(path: string): never {
  throw new ApiFailure("conflict", [{ path, message: "Admission conflict" }]);
}
async function audit(v: Viewer, id: string, action: string, body: object) {
  await appendAudit(v, {
    module: "M12",
    action: "m12.application." + action,
    targetType: "application",
    targetId: id,
    fields: Object.keys(body),
  });
}
export const m12Writes = [
  writeRoute("post", "/applications", manager, async ({ viewer: v, request }) => {
    const data = await readBody(request, ApplyInputSchema);
    const enquiry = own(db.enquiries, v, data.enquiryId);
    const { tenantId, institutionId } = enquiry;
    check(v, institutionId, enquiry.campusId);
    const apps = ofTenant(db.applications, tenantId);
    if (
      ["applied", "lost"].includes(enquiry.status) ||
      apps.some((r) => r.enquiryId === enquiry.id)
    )
      conflict("enquiryId");
    if (
      !ofTenant(db.programs, tenantId).some(
        (p) =>
          p.id === data.programId &&
          p.active &&
          p.institutionId === institutionId &&
          (!enquiry.programId || p.id === enquiry.programId),
      )
    )
      invalid("programId", "Invalid programme");
    if (
      !ofTenant(db.calendars, tenantId).some(
        (y) => y.id === data.academicYearId && y.institutionId === institutionId,
      )
    )
      invalid("academicYearId", "Invalid year");
    if (
      data.formId &&
      !ofTenant(db.formDefinitions, tenantId).some(
        (f) => f.id === data.formId && f.entity === "application" && f.published,
      )
    )
      invalid("formId", "Invalid form");
    const today = tenantDate(tenantId);
    const { dateOfBirth, applicationNumber, formName, ...rest } = data;
    if (dateOfBirth > today || dateOfBirth < "1900-01-01")
      invalid("dateOfBirth", "Invalid birth date");
    if (
      apps.some(
        (a) =>
          a.institutionId === institutionId &&
          a.applicationNumber.toLowerCase() === applicationNumber.toLowerCase(),
      )
    )
      conflict("applicationNumber");
    if (
      ofTenant(db.people, tenantId).some(
        (p) =>
          p.dateOfBirth === dateOfBirth &&
          p.legalName.toLowerCase() === enquiry.learnerName.toLowerCase(),
      )
    )
      conflict("dateOfBirth");
    const now = new Date().toISOString();
    const stamps = { tenantId, createdAt: now, updatedAt: now };
    const formId = data.formId ?? newId("frm");
    if (formName) {
      if (
        ofTenant(db.formDefinitions, tenantId).some(
          (f) => f.entity === "application" && f.published,
        )
      )
        conflict("formId");
      db.formDefinitions = upsert(db.formDefinitions, {
        ...stamps,
        id: formId,
        name: formName,
        entity: "application",
        fieldKeys: ["applicationNumber", "dateOfBirth"],
        public: false,
        published: true,
      });
    }
    const applicantPersonId = newId("per");
    const id = newId("app");
    db.people = upsert(db.people, {
      ...stamps,
      id: applicantPersonId,
      legalName: enquiry.learnerName,
      preferredName: null,
      dateOfBirth,
      isMinor: String(Number(dateOfBirth.slice(0, 4)) + 18) + dateOfBirth.slice(4) > today,
      email: null,
      phone: null,
      preferredLocale: null,
      retentionState: "active",
    });
    db.applications = upsert(db.applications, {
      ...stamps,
      ...rest,
      formId,
      id,
      applicationNumber,
      institutionId,
      applicantPersonId,
      yearLevelId: null,
      guardianPersonIds: [],
      answers: {},
      documentIds: [],
      status: "submitted",
      submittedAt: now,
      decidedAt: null,
    });
    db.enquiries = upsert(db.enquiries, { ...enquiry, status: "applied", updatedAt: now });
    await audit(v, id, "submitted", data);
    return json({ id }, 201);
  }),
  writeRoute(
    "post",
    "/applications/:id/decision",
    manager,
    async ({ viewer: v, request, params }) => {
      const data = await readBody(request, DecisionInputSchema);
      const app = own(db.applications, v, params["id"]);
      const { tenantId, institutionId, programId } = app;
      const campus = app.enquiryId ? own(db.enquiries, v, app.enquiryId).campusId : null;
      check(v, institutionId, campus);
      const today = tenantDate(tenantId);
      const pending = ["submitted", "under_review", "test_scheduled"].includes(app.status);
      const now = new Date().toISOString();
      let status: ApplicationStatus;
      let id: string;
      if (data.action === "waitlist") {
        if (!pending) conflict("action");
        id = newId("wait");
        const positions = ofTenant(db.waitlistEntries, tenantId)
          .filter((r) => r.programId === programId)
          .map((r) => r.position);
        db.waitlistEntries = upsert(db.waitlistEntries, {
          id,
          tenantId,
          programId,
          applicationId: app.id,
          position: Math.max(0, ...positions) + 1,
          addedAt: now,
        });
        status = "waitlisted";
      } else if (data.action === "offer") {
        if (!pending && app.status !== "waitlisted") conflict("action");
        const group = own(db.classGroups, v, data.classGroupId);
        if (
          group.institutionId !== institutionId ||
          group.academicYearId !== app.academicYearId ||
          group.programId !== programId ||
          (app.yearLevelId && app.yearLevelId !== group.yearLevelId) ||
          (campus && group.campusId && campus !== group.campusId)
        )
          throw new ApiFailure("not_found");
        check(v, institutionId, group.campusId ?? campus);
        if (data.expiresOn < today) invalid("expiresOn", "Already expired");
        const used = ofTenant(db.enrolments, tenantId).filter(
          (r) => r.classGroupId === group.id && r.status === "active",
        ).length;
        const reserved = ofTenant(db.admissionOffers, tenantId).filter(
          (r) =>
            r.classGroupId === group.id &&
            (r.status === "accepted" || (r.status === "open" && r.expiresOn >= today)),
        ).length;
        if (group.capacity !== null && used + reserved >= group.capacity) conflict("classGroupId");
        id = newId("off");
        db.admissionOffers = upsert(db.admissionOffers, {
          id,
          tenantId,
          applicationId: app.id,
          classGroupId: group.id,
          status: "open",
          expiresOn: data.expiresOn,
          respondedAt: null,
          createdAt: now,
        });
        status = "offered";
      } else {
        if (app.status !== "offered") conflict("action");
        const row = own(db.admissionOffers, v, data.offerId);
        if (row.applicationId !== app.id) throw new ApiFailure("not_found");
        if (row.classGroupId) {
          const g = own(db.classGroups, v, row.classGroupId);
          check(v, g.institutionId, g.campusId ?? campus);
        }
        if (row.status !== "open" || (data.action === "expire") !== row.expiresOn < today)
          conflict("offerId");
        id = row.id;
        status =
          data.action === "accept"
            ? "accepted"
            : data.action === "decline"
              ? "withdrawn"
              : "under_review";
        db.admissionOffers = upsert(db.admissionOffers, {
          ...row,
          status:
            data.action === "accept"
              ? "accepted"
              : data.action === "decline"
                ? "declined"
                : "expired",
          respondedAt: data.action === "expire" ? null : now,
        });
      }
      db.applications = upsert(db.applications, {
        ...app,
        status,
        updatedAt: now,
        decidedAt: ["withdrawn", "under_review"].includes(status) ? null : now,
      });
      await audit(v, app.id, data.action, data);
      return json({ id }, 200);
    },
  ),
];
