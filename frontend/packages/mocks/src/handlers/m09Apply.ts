import {
  ClassGroupInputSchema,
  GuardianInputSchema,
  LearnerInputSchema,
  ImportApplyInputSchema,
  type ImportApplyResult,
  type RoleProfile,
} from "@nexus/contracts";
import { ApiFailure, entitled, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { fingerprints, fingerprint, issue } from "./m09Preview";
import { parseFile } from "./m09Files";

import { createGuardian } from "./m14Writes";
import { saveGroup } from "./m15Classes";
import { own } from "./m15Writes";
import { openingInvoice } from "./m18Opening";
import { createRecord } from "./m47-records";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

const rights = {
  enrolment: ["M15", "m15.structure.manage"],
  learner: ["M13", "m13.learner.manage"],
  guardian: ["M14", "m14.family.manage"],
  staff: ["M47", "m47.staff.manage"],
  fee_balance: ["M18", "m18.fees.manage"],
} as const;

function one<T>(rows: T[]) {
  if (rows.length !== 1) throw new ApiFailure("invalid_request");
  return rows[0]!;
}

async function save(viewer: Viewer, p: RoleProfile, entity: string, v: Record<string, string>) {
  const { tenantId } = viewer;
  const { institutionId, campusId } = p;
  const years = ofTenant(db.calendars, tenantId).filter((c) => c.institutionId === institutionId);
  const contact = {
    legalName: v["legalName"],
    email: v["email"] || null,
    phone: v["phone"] || null,
  };
  if (entity === "enrolment") {
    const year = one(years.filter((c) => c.academicYear === v["academicYear"]));
    const program = one(
      ofTenant(db.programs, tenantId).filter(
        (r) =>
          r.institutionId === institutionId &&
          r.code.toLowerCase() === v["programCode"]!.toLowerCase(),
      ),
    );
    await saveGroup(
      viewer,
      ClassGroupInputSchema.parse({
        campusId,
        academicYearId: year.id,
        programId: program.id,
        yearLevelId: null,
        kind: "section",
        code: v["classCode"],
        name: v["className"],
        capacity: v["capacity"] ? Number(v["capacity"]) : null,
        homeroomStaffProfileId: null,
      }),
    );
  } else if (entity === "learner") {
    const start = v["admissionDate"]!;
    const group = v["classCode"]
      ? one(
          ofTenant(db.classGroups, tenantId).filter(
            (g) =>
              g.institutionId === institutionId &&
              allowedAt(viewer, "m09.import.manage", institutionId, g.campusId) &&
              g.code.toLowerCase() === v["classCode"]!.toLowerCase() &&
              years.some(
                (y) => y.id === g.academicYearId && y.startsOn <= start && start <= y.endsOn,
              ),
          ),
        )
      : null;
    const { create } = await import("./m13Writes");
    await create(
      viewer,
      LearnerInputSchema.parse({
        ...contact,
        institutionId,
        campusId: group ? group.campusId : campusId,
        preferredName: null,
        learnerNumber: v["learnerNumber"],
        dateOfBirth: v["dateOfBirth"],
        admissionDate: start,
        isAnotherPerson: false,
        enrolment: group
          ? { classGroupId: group.id, rollNumber: null, effectiveFrom: start }
          : null,
      }),
    );
  } else if (entity === "guardian") {
    const child = one(
      ofTenant(db.learners, tenantId).filter(
        (l) =>
          l.institutionId === institutionId &&
          allowedAt(viewer, "m09.import.manage", institutionId, l.campusId) &&
          l.learnerNumber.toLowerCase() === v["learnerNumber"]!.toLowerCase(),
      ),
    );
    await createGuardian(
      viewer,
      GuardianInputSchema.parse({
        learnerPersonId: child.personId,
        guardianPersonId: null,
        newGuardian: { ...contact, confirmedDistinct: false },
        kind: "other",
        parentalResponsibility: false,
        livesWithLearner: false,
        contactPriority: 10,
        pickupRight: "not_allowed",
        courtOrderNote: null,
        effectiveFrom: tenantDate(tenantId),
        effectiveTo: null,
      }),
    );
  } else if (entity === "fee_balance") {
    const owing = one(
      ofTenant(db.learners, tenantId).filter(
        (l) =>
          l.institutionId === institutionId &&
          allowedAt(viewer, "m09.import.manage", institutionId, l.campusId) &&
          l.learnerNumber.toLowerCase() === v["learnerNumber"]!.toLowerCase(),
      ),
    );
    await openingInvoice(viewer, owing, {
      number: v["invoiceNumber"]!,
      headCode: v["feeHeadCode"]!,
      currency: v["currency"]!,
      amount: Number(v["amountMinor"]),
      dueOn: v["dueOn"]!,
    });
  } else {
    const people = ofTenant(db.people, tenantId).filter(
      (r) => r.email?.toLowerCase() === v["staffEmail"]!.toLowerCase(),
    );
    const staff = one(
      ofTenant(db.roleProfiles, tenantId).filter(
        (r) =>
          r.institutionId === institutionId &&
          allowedAt(viewer, "m09.import.manage", institutionId, r.campusId) &&
          r.kind === "staff" &&
          r.status === "active" &&
          people.some((a) => a.id === r.personId),
      ),
    );
    const response = createRecord({
      viewer,
      now: new Date(),
      key: () => newId("imp"),
      raw: {
        staffProfileId: staff.id,
        employeeNumber: v["employeeNumber"],
        employmentType: v["employmentType"],
        startDate: v["startDate"],
        status: "onboarding",
        positionId: null,
        endDate: null,
        probationEndsOn: null,
        lineManagerStaffProfileId: null,
      },
    });
    if (!response.ok) throw new ApiFailure("invalid_request");
  }
}

const busy = new WeakSet<object>();
export const applyHandler = writeRoute(
  "post",
  "/import-jobs/:id/apply",
  { module: "M09", permission: "m09.import.manage" },
  async ({ viewer, params, request }) => {
    const job = own(db.importJobs, viewer, params["id"]);
    const p = own(db.roleProfiles, viewer, job.createdByStaffProfileId);
    const today = tenantDate(viewer.tenantId);
    if (
      p.personId !== viewer.personId ||
      p.kind !== "staff" ||
      p.status !== "active" ||
      p.effectiveFrom > today ||
      (p.effectiveTo && p.effectiveTo < today)
    )
      throw new ApiFailure("not_found");
    const data = await readBody(request, ImportApplyInputSchema);
    const hash = await fingerprint(data.content);
    if (
      job.entity === "mark" ||
      job.status !== "dry_run_ready" ||
      hash !== fingerprints.get(job) ||
      busy.has(job)
    )
      throw new ApiFailure("conflict");
    const [module, right] = rights[job.entity];
    if (
      !entitled(viewer.tenantId, module) ||
      !viewer.permissions.has(right) ||
      !allowedAt(viewer, "m09.import.manage", p.institutionId, p.campusId)
    )
      throw new ApiFailure("forbidden");
    const columns = [...db.columnMappings].reverse().find((c) => c.jobId === job.id)!.columns;
    busy.add(job);
    const snapshot = {
      people: db.people,
      roleProfiles: db.roleProfiles,
      learners: db.learners,
      enrolments: db.enrolments,
      guardianLinks: db.guardianLinks,
      guardianRelationships: db.guardianRelationships,
      classGroups: db.classGroups,
      staffEmployments: db.staffEmployments,
      feeInvoices: db.feeInvoices,
      auditEvents: db.auditEvents,
    };
    db.staffEmployments = [...db.staffEmployments];
    db.auditEvents = [...db.auditEvents];
    let committed = false;
    try {
      const { rows } = await parseFile(data.content, job.sourceFormat);
      const seen = new Set<string>();
      const result: ImportApplyResult = { accepted: [], issues: [], rejected: [] };
      for (const [i, row] of rows.entries()) {
        const values = Object.fromEntries(
          columns.flatMap((c, j) => (c.target ? [[c.target, row[j]!.trim()]] : [])),
        ) as Record<string, string>;
        const problem = issue(job.entity, values, seen);
        let code: string | undefined = problem?.[1];
        if (!problem) {
          try {
            await save(viewer, p, job.entity, values);
          } catch (e) {
            if (e instanceof ApiFailure) code = e.code === "conflict" ? "duplicate" : "reference";
            else if (e instanceof Error && e.name === "ZodError") code = "invalid";
            else throw e;
          }
        }
        if (code) {
          result.issues.push({
            rowNumber: i + 2,
            column: problem?.[0] ?? null,
            severity: "error",
            code,
            messageKey: "m09.check." + code,
          });
          if (!data.accept) result.rejected.push(values);
        } else result.accepted.push(i + 2);
      }
      if (data.accept) {
        if (JSON.stringify(data.accept) !== JSON.stringify(result.accepted))
          throw new ApiFailure("conflict");
        await appendAudit(viewer, {
          module: "M09",
          action: "m09.importJob.applied",
          targetType: "importJob",
          targetId: job.id,
          fields: ["validRows", "errorRows"],
        });
        const now = new Date().toISOString();
        Object.assign(job, {
          status: "completed",
          updatedAt: now,
          rollbackUntil: now,
          validRows: result.accepted.length,
          errorRows: result.issues.length,
        });
        db.importRowIssues[job.id] = result.issues;
        committed = true;
      }
      return json(result, 200);
    } finally {
      if (!committed) Object.assign(db, snapshot);
      busy.delete(job);
    }
  },
);
