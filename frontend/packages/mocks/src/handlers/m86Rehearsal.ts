import {
  RehearsalSchema,
  RunListSchema,
  type ModuleId,
  type PromotionDecision,
  type RehearsalKey,
  type RolloverRun,
  type RunListInput,
} from "@nexus/contracts";
import { ApiFailure, entitled, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { clash } from "./m18Setup";
import { decisionsOf, placements } from "./m86Plan";

/* What is not ready for the next year, and the lists with names (NEX-816), as `m86/rehearsal.py` and `m86/lists.py`. */

const NAMES = "m13.learner.read";
const ON_LIST = { promotion: ["promote", "graduate"], detention: ["detain"] };

interface Found {
  readonly count: number;
  readonly classGroupIds?: readonly string[];
  readonly amounts?: Readonly<Record<string, number>>;
}

const CHECKS: readonly (readonly [RehearsalKey, ModuleId, string])[] = [
  ["placement", "M86", "m86.rollover.read"],
  ["capacity", "M86", "m86.rollover.read"],
  ["class_teacher", "M15", "m15.structure.read"],
  ["subjects", "M15", "m15.structure.read"],
  ["teachers", "M15", "m15.structure.read"],
  ["timetable", "M16", "m16.timetable.read"],
  ["fee_plans", "M18", "m18.fees.read"],
  ["arrears", "M18", "m18.fees.read"],
  ["refunds", "M18", "m18.fees.read"],
  ["exams", "M21", "m21.exams.read"],
  ["report_cards", "M22", "m22.reports.read"],
  ["transport", "M52", "m52.transport.read"],
  ["hostel", "M53", "m53.hostel.read"],
  ["courses", "M30", "m30.course.read"],
];

function sums(rows: readonly { readonly currency: string; readonly amount: number }[]) {
  const totals: Record<string, number> = {};
  for (const row of rows) totals[row.currency] = (totals[row.currency] ?? 0) + row.amount;
  return totals;
}

function finder(run: RolloverRun): Record<RehearsalKey, () => Found> {
  const decisions = decisionsOf(run);
  const learners = new Set(decisions.map((row) => row.learnerId));
  const leaving = new Set(
    decisions
      .filter((row) => row.action === "graduate" || row.action === "transfer")
      .map((row) => row.learnerId),
  );
  const incoming = (id: string) => decisions.filter((row) => row.toClassGroupId === id).length;
  const targets = db.classGroups.filter((group) => incoming(group.id) > 0);
  const offerings = db.subjectOfferings.filter(
    (row) =>
      row.academicYearId === run.toAcademicYearId &&
      targets.some((group) => group.id === row.classGroupId),
  );
  const classes = (ids: readonly string[]): Found => ({
    count: ids.length,
    classGroupIds: [...new Set(ids)],
  });
  const without = (ready: (group: (typeof targets)[number]) => boolean) =>
    classes(targets.filter((group) => !ready(group)).map((group) => group.id));
  const here = { institutionId: run.institutionId, academicYearId: run.fromAcademicYearId };
  const ofOldYear = (row: { institutionId: string; academicYearId: string | null }) =>
    row.institutionId === here.institutionId && row.academicYearId === here.academicYearId;
  const today = new Date().toISOString().slice(0, 10);
  return {
    placement: () => {
      const skipped = decisions
        .filter((row) => row.action === "skip")
        .map((row) => placements(run).find((old) => old.learnerId === row.learnerId)?.classGroupId);
      return {
        count: skipped.length,
        classGroupIds: [...new Set(skipped.filter((id) => id !== undefined))],
      };
    },
    capacity: () =>
      classes(
        targets
          .filter((group) => {
            const there = db.enrolments.filter(
              (row) => row.classGroupId === group.id && row.status === "active",
            );
            return group.capacity !== null && there.length + incoming(group.id) > group.capacity;
          })
          .map((group) => group.id),
      ),
    class_teacher: () => without((group) => group.homeroomStaffProfileId !== null),
    subjects: () => without((group) => offerings.some((row) => row.classGroupId === group.id)),
    teachers: () =>
      classes(
        offerings.filter((row) => row.staffProfileIds.length === 0).map((row) => row.classGroupId),
      ),
    timetable: () =>
      without((group) =>
        offerings.some(
          (row) =>
            row.classGroupId === group.id &&
            db.timetableSlots.some((slot) => slot.subjectOfferingId === row.id),
        ),
      ),
    fee_plans: () =>
      without((group) =>
        db.feePlans.some(
          (plan) =>
            plan.institutionId === run.institutionId &&
            plan.academicYearId === run.toAcademicYearId &&
            [null, group.programId].includes(plan.programId) &&
            [null, group.yearLevelId].includes(plan.yearLevelId),
        ),
      ),
    arrears: () => {
      const due = db.feeInvoices.filter(
        (row) =>
          learners.has(row.learnerId) &&
          (row.status === "issued" || row.status === "part_paid") &&
          row.total > row.paid,
      );
      return {
        count: new Set(due.map((row) => row.learnerId)).size,
        amounts: sums(due.map((row) => ({ ...row, amount: row.total - row.paid }))),
      };
    },
    refunds: () => {
      const invoices = new Set(
        db.feeInvoices.filter((row) => learners.has(row.learnerId)).map((row) => row.id),
      );
      const open = db.feeRefunds.flatMap((row) => {
        const payment = db.feePayments.find((paid) => paid.id === row.paymentId);
        const ours = payment?.invoiceIds.some((id) => invoices.has(id));
        return payment && ours && (row.status === "requested" || row.status === "approved")
          ? [{ currency: payment.currency, amount: row.amount }]
          : [];
      });
      return { count: open.length, amounts: sums(open) };
    },
    exams: () => ({
      count: db.exams.filter((row) => ofOldYear(row) && row.status !== "published").length,
    }),
    report_cards: () => ({
      count: db.reportCards.filter(
        (row) =>
          learners.has(row.learnerId) &&
          row.academicYearId === run.fromAcademicYearId &&
          (row.status === "draft" || row.status === "approved"),
      ).length,
    }),
    transport: () => ({
      count: new Set(
        db.stopAssignments
          .filter(
            (row) => leaving.has(row.learnerId) && (row.validTo === null || row.validTo >= today),
          )
          .map((row) => row.learnerId),
      ).size,
    }),
    hostel: () => ({
      count: new Set(
        db.bedAllocations
          .filter((row) => leaving.has(row.learnerId) && row.status === "active")
          .map((row) => row.learnerId),
      ).size,
    }),
    courses: () => ({
      count: db.courseSpaces.filter((row) => ofOldYear(row) && row.status !== "archived").length,
    }),
  };
}

export function rehearsalOf(viewer: Viewer, run: RolloverRun) {
  if (run.status !== "dry_run_ready") clash("status", "Only a dry run is rehearsed");
  const find = finder(run);
  return RehearsalSchema.parse({
    checks: CHECKS.map(([key, module, right]) => {
      const closed = !entitled(viewer.tenantId, module)
        ? "module_off"
        : !allowedAt(viewer, right, run.institutionId, null)
          ? "no_access"
          : null;
      const found = closed ? { count: 0 } : find[key]();
      return {
        key,
        state: closed ?? (found.count > 0 ? "attention" : "ok"),
        count: found.count,
        classGroupIds: found.classGroupIds ?? [],
        amounts: Object.entries(found.amounts ?? {}).map(([currency, amount]) => ({
          currency,
          amount,
        })),
      };
    }),
  });
}

function nameOf(learnerId: string) {
  const learner = db.learners.find((row) => row.id === learnerId);
  const person = db.people.find((row) => row.id === learner?.personId);
  return person ? (person.preferredName ?? person.legalName) : null;
}

export function withNames(viewer: Viewer, run: RolloverRun, rows: readonly PromotionDecision[]) {
  const named = allowedAt(viewer, NAMES, run.institutionId, null);
  return rows.map((row) => ({ ...row, learnerName: named ? nameOf(row.learnerId) : null }));
}

export function runList(viewer: Viewer, run: RolloverRun, { kind, classGroupId }: RunListInput) {
  if (!allowedAt(viewer, NAMES, run.institutionId, null)) throw new ApiFailure("not_found");
  if (["discarded", "rolled_back", "failed"].includes(run.status)) {
    clash("status", "This run is no longer used");
  }
  const groupOf = (id: string | null | undefined) =>
    db.classGroups.find((row) => row.id === id)?.name ?? null;
  const old = placements(run);
  const rows = decisionsOf(run)
    .filter((row) => ON_LIST[kind].includes(row.action))
    .flatMap((row) => {
      const from = old.find((placed) => placed.learnerId === row.learnerId)?.classGroupId;
      if (!from || (classGroupId !== null && from !== classGroupId)) return [];
      return [
        {
          name: nameOf(row.learnerId) ?? "",
          learnerNumber: db.learners.find((one) => one.id === row.learnerId)?.learnerNumber ?? "",
          fromClass: groupOf(from) ?? "",
          toClass: groupOf(row.toClassGroupId),
          action: row.action,
        },
      ];
    })
    .sort((a, b) => a.fromClass.localeCompare(b.fromClass) || a.name.localeCompare(b.name));
  return RunListSchema.parse({ rows });
}
