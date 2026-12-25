import {
  DecisionsChangeInputSchema,
  PromotionDecisionInputSchema,
  PromotionDecisionReadSchema,
  RolloverClassesSchema,
  RolloverRunInputSchema,
  RolloverRunSchema,
  RunListInputSchema,
  pageSchema,
  type RolloverRun,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid } from "./m15Writes";
import { activeStaffId, clash } from "./m18Setup";
import {
  applyRun,
  bump,
  changedSince,
  countsOf,
  decisionsOf,
  dryRun,
  placements,
  planAgain,
  undoRun,
} from "./m86Plan";
import { rehearsalOf, runList, withNames } from "./m86Rehearsal";
import { found, get, list } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

const READ = "m86.rollover.read";
const MANAGE = "m86.rollover.manage";
const READER = { module: "M86", permission: READ } as const;
const MANAGER = { module: "M86", permission: MANAGE } as const;
const ROLLBACK_DAYS = 14;
const OPEN = new Set<RolloverRun["status"]>(["draft", "dry_run_ready", "running"]);

/** The run when the viewer holds the right at its institution. */
function runAt(viewer: Viewer, id: unknown, permission: string): RolloverRun {
  const run = found(ofTenant(mockDb.rolloverRuns, viewer.tenantId).find((row) => row.id === id));
  if (!allowedAt(viewer, permission, run.institutionId, null)) throw new ApiFailure("not_found");
  return run;
}

function dryRunAt(viewer: Viewer, id: unknown): RolloverRun {
  const run = runAt(viewer, id, MANAGE);
  if (run.status !== "dry_run_ready") clash("status", "The dry run is not open for changes");
  return run;
}

function checkTarget(run: RolloverRun, classGroupId: string | null) {
  const ok = mockDb.classGroups.some(
    (row) =>
      row.id === classGroupId &&
      row.academicYearId === run.toAcademicYearId &&
      row.institutionId === run.institutionId,
  );
  if (classGroupId !== null && !ok) {
    invalid("toClassGroupId", "Choose a class group of the next academic year");
  }
}

const audited = (viewer: Viewer, action: string, targetId: string, fields: string[]) =>
  appendAudit(viewer, {
    module: "M86",
    action: `m86.rolloverRun.${action}`,
    targetType: "rolloverRun",
    targetId,
    fields,
  });

function classesOf(run: RolloverRun) {
  const placed = new Map(placements(run).map((row) => [row.learnerId, row.classGroupId]));
  // The newest placement comes first in the list, so it has to win.
  for (const row of placements(run).reverse()) placed.set(row.learnerId, row.classGroupId);
  const decisions = decisionsOf(run);
  const groups = ofTenant(mockDb.classGroups, run.tenantId)
    .filter((row) => row.institutionId === run.institutionId)
    .sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
  const own = new Set(
    mockDb.rolloverMoves.filter((row) => row.runId === run.id).map((row) => row.newId),
  );
  return RolloverClassesSchema.parse({
    classes: groups
      .map((group) => ({
        classGroupId: group.id,
        name: group.name,
        counts: countsOf(decisions.filter((row) => placed.get(row.learnerId) === group.id)),
      }))
      .filter((row) => Object.values(row.counts).some((count) => count > 0)),
    targets: groups
      .filter((group) => group.academicYearId === run.toAcademicYearId)
      .map((group) => ({
        classGroupId: group.id,
        name: group.name,
        incoming: decisions.filter((row) => row.toClassGroupId === group.id).length,
        enrolled: mockDb.enrolments.filter(
          (row) => row.classGroupId === group.id && row.status === "active" && !own.has(row.id),
        ).length,
        capacity: group.capacity,
      })),
    changedSince: run.status === "dry_run_ready" ? changedSince(run) : 0,
  });
}

/** Year-end runs (M86; D84, D324), as the routes of `m86/router.py`. */
export const m86Handlers = [
  get("/rollover-runs", READER, (ctx) => {
    const runs = ofTenant(mockDb.rolloverRuns, ctx.viewer.tenantId).filter((row) =>
      allowedAt(ctx.viewer, READ, row.institutionId, null),
    );
    return list(ctx, runs, pageSchema(RolloverRunSchema));
  }),
  get("/rollover-runs/:id/decisions", READER, (ctx) => {
    const run = runAt(ctx.viewer, ctx.params["id"], READ);
    const classGroupId = ctx.url.searchParams.get("classGroupId");
    const members = new Set(
      placements(run)
        .filter((row) => row.classGroupId === classGroupId)
        .map((row) => row.learnerId),
    );
    const rows = decisionsOf(run).filter((row) => !classGroupId || members.has(row.learnerId));
    return list(ctx, withNames(ctx.viewer, run, rows), pageSchema(PromotionDecisionReadSchema));
  }),
  get("/rollover-runs/:id/classes", READER, (ctx) =>
    json(classesOf(runAt(ctx.viewer, ctx.params["id"], READ))),
  ),
  get("/rollover-runs/:id/rehearsal", READER, (ctx) =>
    json(rehearsalOf(ctx.viewer, runAt(ctx.viewer, ctx.params["id"], READ))),
  ),
  writeRoute("post", "/rollover-runs/:id/prints", READER, async ({ viewer, request, params }) => {
    const input = await readBody(request, RunListInputSchema);
    const run = runAt(viewer, params["id"], READ);
    const printed = runList(viewer, run, input);
    await audited(viewer, "listPrinted", run.id, ["name", "learnerNumber", "action"]);
    return json(printed);
  }),
  writeRoute("post", "/rollover-runs", MANAGER, async ({ viewer, request }) => {
    const createdByStaffProfileId = activeStaffId(viewer);
    const { tenantId } = viewer;
    const input = await readBody(request, RolloverRunInputSchema);
    if (!allowedAt(viewer, MANAGE, input.institutionId, null)) {
      invalid("institutionId", "Invalid institution");
    }
    const [from, to] = (["fromAcademicYearId", "toAcademicYearId"] as const).map(
      (key) =>
        ofTenant(mockDb.calendars, tenantId).find(
          (row) => row.id === input[key] && row.institutionId === input.institutionId,
        ) ?? invalid(key, "Invalid academic year"),
    );
    if (from!.startsOn >= to!.startsOn) invalid("toAcademicYearId", "Starts after this one");
    const open = ofTenant(mockDb.rolloverRuns, tenantId).some(
      (row) =>
        row.institutionId === input.institutionId &&
        row.fromAcademicYearId === input.fromAcademicYearId &&
        OPEN.has(row.status),
    );
    if (open) clash("fromAcademicYearId", "A rollover run is already open for this year");
    const now = new Date().toISOString();
    const id = newId("roll");
    const decisions = dryRun({ ...input, tenantId, id });
    const run = RolloverRunSchema.parse({
      id,
      tenantId,
      ...input,
      status: "dry_run_ready",
      counts: countsOf(decisions),
      rollbackUntil: null,
      createdByStaffProfileId,
      createdAt: now,
      updatedAt: now,
    });
    mockDb.rolloverRuns.push(run);
    mockDb.promotionDecisions.push(...decisions);
    await audited(viewer, "created", id, Object.keys(input));
    return json(run, 201);
  }),
  writeRoute(
    "put",
    "/rollover-runs/:id/decisions/:decisionId",
    MANAGER,
    async ({ viewer, request, params }) => {
      const overriddenByStaffProfileId = activeStaffId(viewer);
      const run = runAt(viewer, params["id"], MANAGE);
      const decision = found(decisionsOf(run).find((row) => row.id === params["decisionId"]));
      dryRunAt(viewer, run.id);
      const input = await readBody(request, PromotionDecisionInputSchema);
      checkTarget(run, input.toClassGroupId);
      Object.assign(decision, input, { overriddenByStaffProfileId });
      bump(run, { counts: countsOf(decisionsOf(run)) });
      await audited(viewer, "decisionOverridden", run.id, Object.keys(input));
      return json(decision);
    },
  ),
  writeRoute(
    "post",
    "/rollover-runs/:id/decisions/change",
    MANAGER,
    async ({ viewer, request, params }) => {
      const overriddenByStaffProfileId = activeStaffId(viewer);
      const { decisionIds, ...input } = await readBody(request, DecisionsChangeInputSchema);
      const run = dryRunAt(viewer, params["id"]);
      checkTarget(run, input.toClassGroupId);
      const ids = new Set(decisionIds);
      const rows = decisionsOf(run).filter((row) => ids.has(row.id));
      if (rows.length !== ids.size) throw new ApiFailure("not_found");
      for (const row of rows) Object.assign(row, input, { overriddenByStaffProfileId });
      bump(run, { counts: countsOf(decisionsOf(run)) });
      await audited(viewer, "decisionsChanged", run.id, Object.keys(input));
      return json({ changed: rows.length });
    },
  ),
  ...(["refresh", "discard", "confirm", "rollback"] as const).map((step) =>
    writeRoute("post", `/rollover-runs/:id/${step}`, MANAGER, async ({ viewer, params }) => {
      activeStaffId(viewer);
      if (step === "rollback") {
        const run = runAt(viewer, params["id"], MANAGE);
        if (run.rollbackUntil === null || Date.parse(run.rollbackUntil) <= Date.now()) {
          clash("rollbackUntil", "The roll-back window has closed");
        }
        if (!undoRun(run)) clash("learners", "Learners changed after the run");
        bump(run, { status: "rolled_back", rollbackUntil: null });
        await audited(viewer, "rolledBack", run.id, ["status"]);
        return json(run);
      }
      const run = dryRunAt(viewer, params["id"]);
      if (step === "refresh") {
        planAgain(run);
        bump(run, { counts: countsOf(decisionsOf(run)) });
      } else if (step === "discard") {
        bump(run, { status: "discarded" });
      } else {
        if (changedSince(run) > 0) clash("decisions", "Learners changed since the dry run");
        applyRun(run);
        const until = new Date(Date.now() + ROLLBACK_DAYS * 86_400_000).toISOString();
        bump(run, { status: "completed", rollbackUntil: until });
      }
      const done = { refresh: "refreshed", discard: "discarded", confirm: "confirmed" }[step];
      await audited(viewer, done, run.id, [step === "refresh" ? "decisions" : "status"]);
      return json(run);
    }),
  ),
];
