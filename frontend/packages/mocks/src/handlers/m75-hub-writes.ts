import {
  IntegrationConnectionInputSchema,
  IntegrationConnectionSchema,
  MappingDecisionInputSchema,
  MappingSuggestionSchema,
  SyncJobSchema,
  type MappingSuggestion,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { newId } from "./write";

/** M75 services and decisions on suggested matches (NEX-781, D271). */
const MANAGE = { module: "M75", permission: "m75.integrations.manage" } as const;

/** True when either field is already matched, or accepted for another field, in the same service. */
function taken(suggestion: MappingSuggestion): boolean {
  const { id, connectionId, entity, externalField, nexusField } = suggestion;
  const others = [
    ...mockDb.mappingSets
      .filter((set) => set.connectionId === connectionId)
      .flatMap((set) => set.mappings),
    ...mockDb.mappingSuggestions.filter(
      (row) => row.connectionId === connectionId && row.decision === "accepted" && row.id !== id,
    ),
  ];
  return others.some(
    (row) =>
      row.entity === entity &&
      (row.externalField === externalField || row.nexusField === nexusField),
  );
}

export const m75HubWriteHandlers = [
  onlineWrite("post", "/integration-connections", MANAGE, ({ viewer, now, input }) => {
    const row = IntegrationConnectionSchema.parse({
      ...input(IntegrationConnectionInputSchema),
      id: newId("connection"),
      tenantId: viewer.tenantId,
      providerKey: "unassigned",
      externalTenantId: null,
      status: "draft",
      lastErrorCode: null,
      connectedAt: null,
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "integrationConnection",
      fields: ["kind", "name", "status"],
      apply: () => {
        mockDb.integrationConnections.push(row);
      },
    };
  }),
  onlineWrite("post", "/integration-connections/:id/disconnect", MANAGE, ({ viewer, id, now }) => {
    const old = ownRow(mockDb.integrationConnections, viewer, id);
    if (old.status !== "connected" && old.status !== "error") throw new ApiFailure("conflict");
    const row = IntegrationConnectionSchema.parse({
      ...old,
      status: "disconnected",
      lastErrorCode: null,
      connectedAt: null,
    });
    return {
      row,
      targetType: "integrationConnection",
      fields: ["status", "lastErrorCode", "connectedAt"],
      apply: () => {
        mockDb.integrationConnections = replaceRow(mockDb.integrationConnections, row);
        // A sync that never started leaves the list; a running one stops where it is.
        mockDb.syncJobs = mockDb.syncJobs
          .filter((job) => job.connectionId !== id || job.status !== "queued")
          .map((job) =>
            job.connectionId === id && job.status === "running"
              ? SyncJobSchema.parse({ ...job, status: "cancelled", finishedAt: now })
              : job,
          );
      },
    };
  }),
  onlineWrite("delete", "/integration-connections/:id", MANAGE, ({ viewer, id }) => {
    const row = ownRow(mockDb.integrationConnections, viewer, id);
    if (row.status !== "draft" && row.status !== "disconnected") throw new ApiFailure("conflict");
    const kept = (item: { readonly connectionId: string }) => item.connectionId !== id;
    return {
      row,
      targetType: "integrationConnection",
      fields: ["deleted"],
      apply: () => {
        mockDb.integrationConnections = mockDb.integrationConnections.filter((x) => x.id !== id);
        mockDb.syncJobs = mockDb.syncJobs.filter(kept);
        mockDb.mappingSets = mockDb.mappingSets.filter(kept);
        mockDb.mappingSuggestions = mockDb.mappingSuggestions.filter(kept);
      },
    };
  }),
  onlineWrite(
    "post",
    "/integration-mapping-suggestions/:id/decision",
    MANAGE,
    ({ viewer, staffId, id, now, input }) => {
      const { decision } = input(MappingDecisionInputSchema);
      const old = ownRow(mockDb.mappingSuggestions, viewer, id);
      if (old.decision !== "pending" || (decision === "accepted" && taken(old))) {
        throw new ApiFailure("conflict");
      }
      const row = MappingSuggestionSchema.parse({
        ...old,
        decision,
        decidedByStaffProfileId: staffId,
        decidedAt: now,
      });
      return {
        row,
        targetType: "mappingSuggestion",
        fields: ["decision", "decidedByStaffProfileId", "decidedAt"],
        apply: () => {
          mockDb.mappingSuggestions = replaceRow(mockDb.mappingSuggestions, row);
        },
      };
    },
  ),
];
