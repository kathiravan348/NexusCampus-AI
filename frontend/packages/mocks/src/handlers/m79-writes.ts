import {
  EdgeCodeIssuedSchema,
  EdgeConflictResolveInputSchema,
  EdgeEnrolmentDecisionSchema,
  EdgeEnrolmentSchema,
  EdgeNodeInputSchema,
  EdgeNodeSchema,
  EdgeRetireInputSchema,
  EdgeSyncConflictSchema,
  type EdgeEnrolment,
  type EdgeNode,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import {
  onlineWrite,
  ownRow,
  replaceRow,
  type OnlineWrite,
  type OnlineWriteResult,
} from "./online-write";
import { newId } from "./write";

/**
 * M79 adding and retiring servers, deciding who joins and settling conflicts (NEX-770, D276). A joining code is in
 * one answer only; rows keep its last four characters.
 */
const MANAGE = { module: "M79", permission: "m79.edge.manage" } as const;
const DECIDE = { module: "M79", permission: "m79.enrolment.decide" } as const;
const RESOLVE = { module: "M79", permission: "m79.conflicts.resolve" } as const;

const DAY = 24 * 60 * 60 * 1000;
const NODE_VERSION = "7.0.0";
/** 32 characters without 0, 1, I and O, so a code can be typed from a screen without mistakes. */
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

function newCode(): string {
  const picked = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => LETTERS[n % 32]);
  return picked.join("").replace(/(.{4})(?=.)/g, "$1-");
}

/** A request whose code still works. */
const isLive = (row: EdgeEnrolment, now: string) =>
  row.status === "pending" && Date.parse(row.expiresAt) > Date.parse(now);

/** Makes a code for a server that has not joined; an earlier one that was not used ends. */
function askToJoin(
  { viewer, staffId, now }: OnlineWrite,
  node: EdgeNode,
  apply: () => void,
): OnlineWriteResult {
  const code = newCode();
  const expiresAt = new Date(Date.parse(now) + DAY).toISOString();
  const row = EdgeEnrolmentSchema.parse({
    id: newId("edge-enrolment"),
    tenantId: viewer.tenantId,
    nodeId: node.id,
    requestedByStaffProfileId: staffId,
    status: "pending",
    codeHint: code.slice(-4),
    expiresAt,
    approvedByStaffProfileId: null,
    decidedAt: null,
    rejectionReason: null,
    createdAt: now,
  });
  return {
    row: node,
    status: 201,
    once: true,
    body: EdgeCodeIssuedSchema.parse({ nodeId: node.id, code, expiresAt }),
    targetType: "edgeNode",
    fields: ["name", "siteLabel", "enrolment"],
    apply: () => {
      apply();
      mockDb.edgeEnrolments = [
        ...mockDb.edgeEnrolments.map((old) =>
          old.nodeId === node.id && old.status === "pending"
            ? { ...old, status: "expired" as const }
            : old,
        ),
        row,
      ];
    },
  };
}

function changeNode(row: EdgeNode, fields: readonly string[]): OnlineWriteResult {
  return {
    row,
    targetType: "edgeNode",
    fields,
    apply: () => {
      mockDb.edgeNodes = replaceRow(mockDb.edgeNodes, row);
    },
  };
}

/** How many changes the server's newest report says are still waiting on it. */
function waitingOn(nodeId: string): number {
  const reports = mockDb.edgeHealth.filter((row) => row.nodeId === nodeId);
  reports.sort((a, b) => Date.parse(b.reportedAt) - Date.parse(a.reportedAt));
  return reports[0]?.outboxPending ?? 0;
}

export const m79WriteHandlers = [
  onlineWrite("post", "/edge-nodes", MANAGE, (ctx) => {
    const values = ctx.input(EdgeNodeInputSchema);
    const node = EdgeNodeSchema.parse({
      ...values,
      id: newId("edge-node"),
      tenantId: ctx.viewer.tenantId,
      status: "enrolling",
      softwareVersion: NODE_VERSION,
      servedModules: [],
      encryptionAtRest: true,
      lastSeenAt: null,
      enrolledAt: null,
      retiredAt: null,
      createdAt: ctx.now,
    });
    return askToJoin(ctx, node, () => {
      mockDb.edgeNodes.push(node);
    });
  }),
  onlineWrite("post", "/edge-nodes/:id/code", MANAGE, (ctx) => {
    const node = ownRow(mockDb.edgeNodes, ctx.viewer, ctx.id);
    if (node.status !== "enrolling") throw new ApiFailure("conflict");
    return { ...askToJoin(ctx, node, () => undefined), fields: ["enrolment"] };
  }),
  onlineWrite("patch", "/edge-nodes/:id", MANAGE, ({ viewer, id, input }) => {
    const values = input(EdgeNodeInputSchema);
    const old = ownRow(mockDb.edgeNodes, viewer, id);
    if (old.status === "retired") throw new ApiFailure("conflict");
    return changeNode(EdgeNodeSchema.parse({ ...old, ...values }), Object.keys(values));
  }),
  onlineWrite("post", "/edge-nodes/:id/retire", MANAGE, ({ viewer, id, now, input }) => {
    const { loseWaiting } = input(EdgeRetireInputSchema);
    const old = ownRow(mockDb.edgeNodes, viewer, id);
    if (old.status === "retired" || old.status === "enrolling") throw new ApiFailure("conflict");
    if (waitingOn(id) > 0 && !loseWaiting) throw new ApiFailure("conflict");
    return changeNode(EdgeNodeSchema.parse({ ...old, status: "retired", retiredAt: now }), [
      "status",
      "retiredAt",
    ]);
  }),
  onlineWrite("delete", "/edge-nodes/:id", MANAGE, ({ viewer, id }) => {
    const row = ownRow(mockDb.edgeNodes, viewer, id);
    if (row.status !== "enrolling") throw new ApiFailure("conflict");
    return {
      row,
      targetType: "edgeNode",
      fields: ["removed"],
      apply: () => {
        mockDb.edgeNodes = mockDb.edgeNodes.filter((node) => node.id !== id);
        mockDb.edgeEnrolments = mockDb.edgeEnrolments.filter((old) => old.nodeId !== id);
      },
    };
  }),
  onlineWrite("post", "/edge-enrolments/:id/decision", DECIDE, (ctx) => {
    const { viewer, staffId, now } = ctx;
    const decided = ctx.input(EdgeEnrolmentDecisionSchema);
    const old = ownRow(mockDb.edgeEnrolments, viewer, ctx.id);
    const node = ownRow(mockDb.edgeNodes, viewer, old.nodeId);
    if (!isLive(old, now) || node.status !== "enrolling") throw new ApiFailure("conflict");
    // Two people: whoever asked for the code can never decide it.
    if (old.requestedByStaffProfileId === staffId) throw new ApiFailure("conflict");
    const approve = decided.decision === "approve";
    const row = EdgeEnrolmentSchema.parse({
      ...old,
      status: approve ? "approved" : "rejected",
      approvedByStaffProfileId: staffId,
      decidedAt: now,
      rejectionReason: approve ? null : decided.reason,
    });
    return {
      row,
      targetType: "edgeEnrolment",
      fields: ["status", "approvedByStaffProfileId", "decidedAt", "rejectionReason"],
      apply: () => {
        mockDb.edgeEnrolments = replaceRow(mockDb.edgeEnrolments, row);
        if (!approve) return;
        const joined = EdgeNodeSchema.parse({ ...node, status: "offline", enrolledAt: now });
        mockDb.edgeNodes = replaceRow(mockDb.edgeNodes, joined);
      },
    };
  }),
  onlineWrite("post", "/edge-sync-conflicts/:id/resolve", RESOLVE, ({ viewer, id, now, input }) => {
    const { resolution } = input(EdgeConflictResolveInputSchema);
    const old = ownRow(mockDb.edgeConflicts, viewer, id);
    const kept = old.safetyRecord || old.mergeRule === "append-only";
    if (old.status !== "open" || (kept && resolution === "keep_client")) {
      throw new ApiFailure("conflict");
    }
    const row = EdgeSyncConflictSchema.parse({
      ...old,
      status: "resolved",
      resolution,
      resolvedAt: now,
    });
    return {
      row,
      targetType: "edgeSyncConflict",
      fields: ["status", "resolution", "resolvedAt"],
      apply: () => {
        mockDb.edgeConflicts = replaceRow(mockDb.edgeConflicts, row);
      },
    };
  }),
];
