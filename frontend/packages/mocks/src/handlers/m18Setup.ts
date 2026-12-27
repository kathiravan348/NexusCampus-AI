import {
  ConcessionEndInputSchema,
  ConcessionInputSchema,
  ConcessionSchema,
  FeeHeadInputSchema,
  FeeHeadSchema,
  FeePlanInputSchema,
  FeePlanSchema,
  type FeeHead,
  type FeeHeadInput,
  type FeePlan,
  type FeePlanInput,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer, tenantDate } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid, own, upsert } from "./m15Writes";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Fee heads, plans and concessions (NEX-806): the same order and errors as `m18/setup.py`. */

export const MANAGE = { module: "M18", permission: "m18.fees.manage" } as const;

export function clash(path: string, message: string): never {
  throw new ApiFailure("conflict", [{ path, message }]);
}

/** The instalment each invoice of this demo was made for (NEX-807); the code in lower case. */
export const billedAs = new Map<string, { readonly planId: string; readonly code: string }>();

/** An invoice in force for this instalment: of one learner, or of anybody. */
export const isBilled = (planId: string, code: string, learnerId?: string) =>
  mockDb.feeInvoices.some((row) => {
    const made = billedAs.get(row.id);
    return (
      made?.planId === planId &&
      made.code === code.toLowerCase() &&
      row.status !== "void" &&
      (learnerId === undefined || row.learnerId === learnerId)
    );
  });

/** The staff profile the viewer acts with today; without one, fee money and setup stay closed. */
export function activeStaffId(viewer: Viewer): string {
  const today = tenantDate(viewer.tenantId);
  const profile = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
    (row) =>
      row.kind === "staff" &&
      row.personId === viewer.personId &&
      row.status === "active" &&
      row.effectiveFrom <= today &&
      (row.effectiveTo === null || row.effectiveTo >= today),
  );
  if (!profile) throw new ApiFailure("forbidden");
  return profile.id;
}

export const manages = (viewer: Viewer, institutionId: string) =>
  allowedAt(viewer, MANAGE.permission, institutionId, null);

/** The row to change (`null` for a new one), at a place where the viewer manages fees. */
function target<T extends FeeHead | FeePlan>(
  viewer: Viewer,
  rows: readonly T[],
  id: string | null,
  institutionId: string,
): T | null {
  if (id === null) {
    if (!manages(viewer, institutionId)) {
      invalid("institutionId", "Institution does not belong to your place");
    }
    return null;
  }
  const row = own(rows, viewer, id);
  if (!manages(viewer, row.institutionId)) throw new ApiFailure("not_found");
  if (row.institutionId !== institutionId) invalid("institutionId", "It stays in its institution");
  return row;
}

const fieldsOf = (input: object) => Object.keys(input).filter((key) => key !== "institutionId");

async function saveHead(viewer: Viewer, input: FeeHeadInput, id: string | null) {
  activeStaffId(viewer);
  const old = target(viewer, mockDb.feeHeads, id, input.institutionId);
  const taken = mockDb.feeHeads.some(
    (row) =>
      row.institutionId === input.institutionId &&
      row.id !== id &&
      row.code.toLowerCase() === input.code.toLowerCase(),
  );
  if (taken) clash("code", "This code already exists in the institution");
  const row = FeeHeadSchema.parse({
    ...input,
    id: old?.id ?? newId("fhd"),
    tenantId: viewer.tenantId,
  });
  mockDb.feeHeads = upsert(mockDb.feeHeads, row);
  await appendAudit(viewer, {
    module: "M18",
    action: old ? "m18.feeHead.updated" : "m18.feeHead.created",
    targetType: "feeHead",
    targetId: row.id,
    fields: fieldsOf(input),
  });
  return row;
}

const totalOf = (plan: Pick<FeePlan, "lines">) =>
  plan.lines.reduce((sum, line) => sum + line.amount, 0);

function checkPlan(input: FeePlanInput, old: FeePlan | null) {
  const { institutionId, programId, yearLevelId } = input;
  const inPlace = (rows: readonly { id: string; institutionId: string }[], id: string) =>
    rows.some((row) => row.id === id && row.institutionId === institutionId);
  if (!inPlace(mockDb.calendars, input.academicYearId)) {
    invalid("academicYearId", "Choose an academic year of the institution");
  }
  if (programId !== null && !inPlace(mockDb.programs, programId)) {
    invalid("programId", "Choose a program of the institution");
  }
  if (
    yearLevelId !== null &&
    !mockDb.yearLevels.some((row) => row.id === yearLevelId && row.programId === programId)
  ) {
    invalid("yearLevelId", "Choose a year level of the program");
  }
  input.lines.forEach(({ feeHeadId }, index) => {
    const head = mockDb.feeHeads.find(
      (row) => row.id === feeHeadId && row.institutionId === institutionId,
    );
    // A head that was switched off may stay in a plan that has it, but is not added to one.
    if (!head || !(head.active || old?.lines.some((line) => line.feeHeadId === feeHeadId))) {
      invalid(`lines.${index}.feeHeadId`, "Choose an active fee head of the institution");
    }
  });
  if (!old) return;
  const fixed = mockDb.concessions
    .filter((row) => row.feePlanId === old.id && row.mode === "fixed")
    .map((row) => row.value);
  if (fixed.length > 0 && input.currency !== old.currency) {
    clash("currency", "A concession uses the currency of this plan");
  }
  if (Math.max(0, ...fixed) > totalOf(input))
    clash("lines", "A concession is larger than this plan");
  const codes = new Set(input.instalments.map((item) => item.code.toLowerCase()));
  if (
    old.instalments.some(({ code }) => !codes.has(code.toLowerCase()) && isBilled(old.id, code))
  ) {
    clash("instalments", "An instalment that has invoices stays in the plan");
  }
}

async function savePlan(viewer: Viewer, input: FeePlanInput, id: string | null) {
  activeStaffId(viewer);
  const old = target(viewer, mockDb.feePlans, id, input.institutionId);
  checkPlan(input, old);
  const now = new Date().toISOString();
  const row = FeePlanSchema.parse({
    ...input,
    id: old?.id ?? newId("fpl"),
    tenantId: viewer.tenantId,
    createdAt: old?.createdAt ?? now,
    updatedAt: old && old.createdAt > now ? old.createdAt : now,
  });
  mockDb.feePlans = upsert(mockDb.feePlans, row);
  await appendAudit(viewer, {
    module: "M18",
    action: old ? "m18.feePlan.updated" : "m18.feePlan.created",
    targetType: "feePlan",
    targetId: row.id,
    fields: fieldsOf(input),
  });
  return row;
}

/** The plan when the viewer manages fees at its institution. */
export const planOf = (viewer: Viewer, id: string) =>
  ofTenant(mockDb.feePlans, viewer.tenantId).find(
    (row) => row.id === id && manages(viewer, row.institutionId),
  );

export const m18SetupHandlers = [
  writeRoute("post", "/fee-heads", MANAGE, async ({ viewer, request }) =>
    json(await saveHead(viewer, await readBody(request, FeeHeadInputSchema), null), 201),
  ),
  writeRoute("put", "/fee-heads/:id", MANAGE, async ({ viewer, request, params }) =>
    json(await saveHead(viewer, await readBody(request, FeeHeadInputSchema), params["id"] ?? "")),
  ),
  writeRoute("post", "/fee-plans", MANAGE, async ({ viewer, request }) =>
    json(await savePlan(viewer, await readBody(request, FeePlanInputSchema), null), 201),
  ),
  writeRoute("put", "/fee-plans/:id", MANAGE, async ({ viewer, request, params }) =>
    json(await savePlan(viewer, await readBody(request, FeePlanInputSchema), params["id"] ?? "")),
  ),
  writeRoute("post", "/concessions", MANAGE, async ({ viewer, request }) => {
    const input = await readBody(request, ConcessionInputSchema);
    const staffId = activeStaffId(viewer);
    const plan = planOf(viewer, input.feePlanId);
    if (!plan) return invalid("feePlanId", "Choose a fee plan of your place");
    const learner = ofTenant(mockDb.learners, viewer.tenantId).find(
      (row) => row.id === input.learnerId && row.institutionId === plan.institutionId,
    );
    if (!learner) invalid("learnerId", "Choose a learner of the institution of the plan");
    if (input.mode === "fixed" && input.value > totalOf(plan)) {
      invalid("value", "The concession is larger than the plan");
    }
    const same = mockDb.concessions.some(
      (row) =>
        row.learnerId === input.learnerId &&
        row.feePlanId === plan.id &&
        row.kind === input.kind &&
        (row.validTo === null || row.validTo >= input.validFrom) &&
        (input.validTo === null || row.validFrom <= input.validTo),
    );
    if (same) clash("validFrom", "The learner has this concession on some of these days");
    const row = ConcessionSchema.parse({
      ...input,
      id: newId("con"),
      tenantId: viewer.tenantId,
      approvedByStaffProfileId: staffId,
      createdAt: new Date().toISOString(),
    });
    mockDb.concessions = [...mockDb.concessions, row];
    await appendAudit(viewer, {
      module: "M18",
      action: "m18.concession.created",
      targetType: "concession",
      targetId: row.id,
      fields: Object.keys(input),
    });
    return json(row, 201);
  }),
  writeRoute("post", "/concessions/:id/end", MANAGE, async ({ viewer, request, params }) => {
    const { validTo } = await readBody(request, ConcessionEndInputSchema);
    activeStaffId(viewer);
    const old = own(mockDb.concessions, viewer, params["id"]);
    if (!planOf(viewer, old.feePlanId) || old.kind === "award_credit") {
      throw new ApiFailure("not_found");
    }
    if (validTo < old.validFrom) invalid("validTo", "validTo is before validFrom");
    if (old.validTo !== null && validTo > old.validTo) {
      clash("validTo", "The concession ends earlier already");
    }
    const row = ConcessionSchema.parse({ ...old, validTo });
    mockDb.concessions = upsert(mockDb.concessions, row);
    await appendAudit(viewer, {
      module: "M18",
      action: "m18.concession.ended",
      targetType: "concession",
      targetId: row.id,
      fields: ["validTo"],
    });
    return json(row);
  }),
];
