import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EdgeEnrolmentSchema,
  EdgeHealthSchema,
  EdgeNodeSchema,
  EdgeSyncConflictSchema,
} from "../../../contracts/src/edge";
import { EDGE_CONFLICTS, EDGE_ENROLMENTS, EDGE_HEALTH, EDGE_NODES, EDGE_STAFF } from "./edge-nodes";
import { STAFF_EMPLOYMENTS } from "./hr";
import { EDGE_CONFLICT, EDGE_ENROLMENT, EDGE_NODE } from "./ids-stage7-edge";
import { DEVICE_SYNCS } from "./sync";

const sets = [
  [EdgeNodeSchema, EDGE_NODES, EDGE_NODE],
  [EdgeEnrolmentSchema, EDGE_ENROLMENTS, EDGE_ENROLMENT],
  [EdgeSyncConflictSchema, EDGE_CONFLICTS, EDGE_CONFLICT],
] as const;
const all = [EDGE_NODES, EDGE_ENROLMENTS, EDGE_HEALTH, EDGE_CONFLICTS];
const nodeOf = (id: string) => EDGE_NODES.find((node) => node.id === id)!;
const covered = (values: readonly (string | null)[]) => [...new Set(values)].sort();

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(strings) : [];
}
function keys(value: unknown): string[] {
  if (!value || typeof value !== "object") return [];
  const own = Array.isArray(value) ? [] : Object.keys(value);
  return [...own, ...Object.values(value).flatMap(keys)];
}

describe("M79 edge fixtures", () => {
  it("parses every row and uses unique declared ids", () => {
    const ids: string[] = [];
    for (const [schema, rows, declared] of sets) {
      for (const row of rows) {
        expect(schema.safeParse(row).error, row.id).toBeUndefined();
        ids.push(row.id);
      }
      expect(rows.map((row) => row.id).sort()).toEqual(Object.values(declared).sort());
    }
    expect(new Set(ids).size).toBe(ids.length);
    for (const row of EDGE_HEALTH) {
      expect(EdgeHealthSchema.safeParse(row).error, row.nodeId).toBeUndefined();
    }
  });

  it("enrols each node once, with a second person deciding", () => {
    for (const node of EDGE_NODES) {
      const approved = EDGE_ENROLMENTS.filter(
        (row) => row.nodeId === node.id && row.status === "approved",
      );
      expect(
        approved.map((row) => row.decidedAt),
        node.id,
      ).toEqual(node.status === "enrolling" ? [] : [node.enrolledAt]);
    }
    for (const row of EDGE_ENROLMENTS) {
      expect(row.tenantId, row.id).toBe(nodeOf(row.nodeId).tenantId);
      expect(row.approvedByStaffProfileId, row.id).not.toBe(row.requestedByStaffProfileId);
      for (const staff of [row.requestedByStaffProfileId, row.approvedByStaffProfileId]) {
        if (staff === null) continue;
        const employment = STAFF_EMPLOYMENTS.find((item) => item.staffProfileId === staff);
        expect(employment?.tenantId, row.id).toBe(row.tenantId);
      }
      if (row.decidedAt !== null) {
        expect(Date.parse(row.decidedAt)).toBeLessThanOrEqual(Date.parse(row.expiresAt));
      }
    }
    expect(new Set(EDGE_ENROLMENTS.map((row) => row.codeHint)).size).toBe(EDGE_ENROLMENTS.length);
    expect(Object.values(EDGE_STAFF).every((row) => row.requester !== row.approver)).toBe(true);
  });

  it("reports health once for every enrolled node", () => {
    const enrolled = EDGE_NODES.filter((node) => node.enrolledAt !== null).map((node) => node.id);
    expect(EDGE_HEALTH.map((row) => row.nodeId).sort()).toEqual(enrolled.sort());
    for (const row of EDGE_HEALTH) {
      expect(row.reportedAt, row.nodeId).toBe(nodeOf(row.nodeId).lastSeenAt);
    }
  });

  it("serves only modules marked L3 in docs/MODULES.md", () => {
    const modules = readFileSync(
      new URL("../../../../../docs/MODULES.md", import.meta.url),
      "utf8",
    ).split(/\r?\n/);
    for (const { moduleId } of EDGE_NODES.flatMap((node) => node.servedModules)) {
      const line = modules.find((text) => text.startsWith(`| ${moduleId} |`));
      expect(line?.split("|")[5]?.trim(), moduleId).toBe("L3");
    }
    const empty = EDGE_NODES.flatMap((node) => node.servedModules).filter(
      (row) => row.referenceDataSyncedAt === null,
    );
    expect(empty.map((row) => row.referenceDataItems)).toEqual([0]);
  });

  it("keeps conflicts inside their node and never overwrites safety records", () => {
    for (const row of EDGE_CONFLICTS) {
      const node = nodeOf(row.nodeId);
      expect(row.tenantId, row.id).toBe(node.tenantId);
      expect(node.servedModules.map((module) => module.moduleId)).toContain(row.moduleId);
      const device = DEVICE_SYNCS.find((item) => item.id === row.deviceId);
      expect(device?.tenantId, row.id).toBe(row.tenantId);
      if (row.safetyRecord || row.mergeRule === "append-only") {
        expect(row.resolution, row.id).not.toBe("keep_client");
      }
    }
  });

  it("covers every status, sync state, merge rule and resolution", () => {
    expect(covered(EDGE_NODES.map((row) => row.status))).toEqual([
      "active",
      "degraded",
      "enrolling",
      "offline",
      "retired",
    ]);
    expect(covered(EDGE_ENROLMENTS.map((row) => row.status))).toEqual([
      "approved",
      "expired",
      "pending",
      "rejected",
    ]);
    expect(covered(EDGE_HEALTH.map((row) => row.syncState))).toEqual([
      "behind",
      "failing",
      "in_sync",
      "paused",
    ]);
    expect(covered(EDGE_CONFLICTS.map((row) => row.mergeRule))).toEqual([
      "append-only",
      "lww-audited",
      "manual-review-only",
    ]);
    expect(
      covered(EDGE_CONFLICTS.flatMap((row) => (row.resolution === null ? [] : [row.resolution]))),
    ).toEqual(["keep_client", "keep_server", "merged"]);
  });

  it("holds hints and counts only", () => {
    for (const key of ["code", "secret", "token", "password", "privateKey"]) {
      expect(keys(all)).not.toContain(key);
    }
    for (const text of strings(all)) {
      expect(text).not.toMatch(/openbao|vault|@|http|\b\d{1,3}(\.\d{1,3}){3}\b/i);
      expect(text).not.toMatch(/\+?\d[\d ()-]{8,}\d(?![\d:T])/);
    }
  });
});
