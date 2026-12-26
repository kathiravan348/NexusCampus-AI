import {
  ConnectorStatusSchema,
  ConnectorEnableSchema,
  ConnectorRetrySchema,
  ConnectorProbeSchema,
  ConnectorMonitorSchema,
  type ConnectorStatus,
  type IntegrationConnection,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { get, ok } from "./route";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { newId } from "./write";

const access = { module: "M75", permission: "m75.integrations.manage" } as const;
const base = "/integration-connections/:id/";
const state = new WeakMap<
  IntegrationConnection,
  { minutes: number; testId: string | null; at: number }
>();
function status(row: IntegrationConnection): ConnectorStatus {
  const latest =
    mockDb.syncJobs
      .filter((j) => j.connectionId === row.id && j.status === "succeeded")
      .map((j) => j.finishedAt)
      .sort()
      .at(-1) ?? null;
  const settings = state.get(row);
  const minutes = settings?.minutes ?? (row.connectedAt ? 60 : null);
  const start = Math.max(
    Date.parse(latest ?? "1970-01-01"),
    Date.parse(row.connectedAt ?? "1970-01-01"),
  );
  return {
    options: row.kind === "oneroster" ? [{ category: "school", provider: "demo-sis" }] : [],
    minutes,
    lastSuccess: latest,
    silent: !!row.connectedAt && !!minutes && Date.now() - start > minutes * 60000,
    testId: settings && Date.now() - settings.at < 600000 ? settings.testId : null,
    retry: null,
  };
}
export const connectorSetupHandlers = [
  get(base + "setup", access, (ctx) =>
    ok(
      ConnectorStatusSchema,
      status(ownRow(mockDb.integrationConnections, ctx.viewer, ctx.params["id"]!)),
    ),
  ),
  onlineWrite("post", base + "monitor", access, ({ viewer, id, input }) => {
    const old = ownRow(mockDb.integrationConnections, viewer, id);
    if (!old.connectedAt) throw new ApiFailure("conflict");
    const { minutes } = input(ConnectorMonitorSchema);
    const row = { ...old };
    state.set(row, { minutes, testId: null, at: Date.now() });
    return {
      row,
      body: status(row),
      targetType: "integrationConnection",
      fields: ["silenceMinutes"],
      apply: () => {
        mockDb.integrationConnections = replaceRow(mockDb.integrationConnections, row);
      },
    };
  }),
  onlineWrite("post", base + "probe", access, ({ viewer, id, input }) => {
    const old = ownRow(mockDb.integrationConnections, viewer, id);
    const { provider, minutes } = input(ConnectorProbeSchema);
    if (old.status !== "draft" || !status(old).options.some((o) => o.provider === provider))
      throw new ApiFailure("conflict");
    const row = { ...old, providerKey: provider };
    state.set(row, { minutes, testId: newId("test"), at: Date.now() });
    return {
      row,
      body: status(row),
      targetType: "integrationConnection",
      fields: ["testId", "minutes"],
      apply: () => {
        mockDb.integrationConnections = replaceRow(mockDb.integrationConnections, row);
      },
    };
  }),
  onlineWrite("post", base + "enable", access, ({ viewer, id, input, now }) => {
    const old = ownRow(mockDb.integrationConnections, viewer, id);
    const { testId } = input(ConnectorEnableSchema);
    const info = status(old);
    if (old.status !== "draft" || info.testId !== testId || !info.minutes)
      throw new ApiFailure("conflict");
    const row = { ...old, status: "connected" as const, connectedAt: now };
    state.set(row, { minutes: info.minutes, testId: null, at: Date.now() });
    return {
      row,
      body: status(row),
      targetType: "integrationConnection",
      fields: ["status", "connectedAt"],
      apply: () => {
        mockDb.integrationConnections = replaceRow(mockDb.integrationConnections, row);
      },
    };
  }),
  onlineWrite("post", base + "retry", access, ({ viewer, id, input }) => {
    ownRow(mockDb.integrationConnections, viewer, id);
    input(ConnectorRetrySchema);
    // The demo has no untouched failed import with an installed target.
    throw new ApiFailure("conflict");
  }),
];
