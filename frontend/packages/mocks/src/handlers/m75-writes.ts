import {
  ApiClientInputSchema,
  ApiClientSchema,
  ApiClientSecretIssuedSchema,
  ApiClientStatusInputSchema,
  PermissionSchema,
  WebhookInputSchema,
  WebhookSecretIssuedSchema,
  WebhookStatusInputSchema,
  WebhookSubscriptionSchema,
} from "@nexus/contracts";
import { z } from "zod";
import { ApiFailure, entitled, type Viewer } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow } from "./online-write";
import { get, ok } from "./route";
import { newId } from "./write";

/** M75 API clients and webhooks (NEX-766, D270). A secret is in one answer only; the mock keeps its last four letters. */
const CLIENTS = { module: "M75", permission: "m75.apiclients.manage" } as const;
const WEBHOOKS = { module: "M75", permission: "m75.webhooks.manage" } as const;

const newSecret = () =>
  `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "").toLowerCase();

/** What the viewer may hand on: their own rights, less sensitive ones and power over access itself. */
const grantable = (viewer: Viewer) =>
  mockDb.permissions.filter(
    ({ code, moduleId, sensitive }) =>
      viewer.permissions.has(code) &&
      entitled(viewer.tenantId, moduleId) &&
      !sensitive &&
      moduleId !== "M75" &&
      (moduleId !== "M02" || code.endsWith(".read")),
  );

export const m75WriteHandlers = [
  get("/api-client-scopes", CLIENTS, ({ viewer }) =>
    ok(z.array(PermissionSchema), grantable(viewer)),
  ),
  onlineWrite("post", "/api-clients", CLIENTS, ({ viewer, staffId, now, input }) => {
    const values = input(ApiClientInputSchema);
    const allowed = new Set(grantable(viewer).map(({ code }) => code));
    if (!values.scopes.every((code) => allowed.has(code))) {
      throw new ApiFailure("invalid_request", [{ path: "scopes", message: "Invalid value" }]);
    }
    const secret = newSecret();
    const row = ApiClientSchema.parse({
      ...values,
      id: newId("api-client"),
      tenantId: viewer.tenantId,
      clientId: `nxc_${crypto.randomUUID().replaceAll("-", "")}`,
      status: "active",
      secretLast4: secret.slice(-4),
      secretRotatedAt: now,
      createdByStaffProfileId: staffId,
      createdAt: now,
      revokedAt: null,
    });
    return {
      row,
      status: 201,
      once: true,
      body: ApiClientSecretIssuedSchema.parse({ clientId: row.clientId, secret, issuedAt: now }),
      targetType: "apiClient",
      fields: ["name", "scopes", "rateLimitPerMinute", "status"],
      apply: () => {
        mockDb.apiClients.push(row);
      },
    };
  }),
  onlineWrite("post", "/api-clients/:id/secret", CLIENTS, ({ viewer, id, now }) => {
    const old = ownRow(mockDb.apiClients, viewer, id);
    if (old.status === "revoked") throw new ApiFailure("conflict");
    const secret = newSecret();
    const row = ApiClientSchema.parse({
      ...old,
      secretLast4: secret.slice(-4),
      secretRotatedAt: now,
    });
    return {
      row,
      once: true,
      body: ApiClientSecretIssuedSchema.parse({ clientId: row.clientId, secret, issuedAt: now }),
      targetType: "apiClient",
      fields: ["secretRotatedAt"],
      apply: () => {
        mockDb.apiClients = replaceRow(mockDb.apiClients, row);
      },
    };
  }),
  onlineWrite("post", "/api-clients/:id/status", CLIENTS, ({ viewer, id, now, input }) => {
    const { status } = input(ApiClientStatusInputSchema);
    const old = ownRow(mockDb.apiClients, viewer, id);
    if (old.status === "revoked" || old.status === status) throw new ApiFailure("conflict");
    const revokedAt = status === "revoked" ? now : null;
    const row = ApiClientSchema.parse({ ...old, status, revokedAt });
    return {
      row,
      targetType: "apiClient",
      fields: ["status", "revokedAt"],
      apply: () => {
        mockDb.apiClients = replaceRow(mockDb.apiClients, row);
      },
    };
  }),
  onlineWrite("post", "/webhook-subscriptions", WEBHOOKS, ({ viewer, now, input }) => {
    const values = input(WebhookInputSchema);
    const secret = newSecret();
    const row = WebhookSubscriptionSchema.parse({
      ...values,
      id: newId("webhook"),
      tenantId: viewer.tenantId,
      status: "active",
      signingSecretLast4: secret.slice(-4),
      signingAlgorithm: "hmac-sha256",
      maxAttempts: 5,
      createdAt: now,
      disabledReason: null,
    });
    return {
      row,
      status: 201,
      once: true,
      body: WebhookSecretIssuedSchema.parse({ id: row.id, secret, issuedAt: now }),
      targetType: "webhookSubscription",
      fields: ["url", "eventTypes", "status"],
      apply: () => {
        mockDb.webhookSubscriptions.push(row);
      },
    };
  }),
  onlineWrite("post", "/webhook-subscriptions/:id/secret", WEBHOOKS, ({ viewer, id, now }) => {
    const old = ownRow(mockDb.webhookSubscriptions, viewer, id);
    const secret = newSecret();
    const row = WebhookSubscriptionSchema.parse({ ...old, signingSecretLast4: secret.slice(-4) });
    return {
      row,
      once: true,
      body: WebhookSecretIssuedSchema.parse({ id: row.id, secret, issuedAt: now }),
      targetType: "webhookSubscription",
      fields: ["signingSecret"],
      apply: () => {
        mockDb.webhookSubscriptions = replaceRow(mockDb.webhookSubscriptions, row);
      },
    };
  }),
  onlineWrite("post", "/webhook-subscriptions/:id/status", WEBHOOKS, ({ viewer, id, input }) => {
    const { status } = input(WebhookStatusInputSchema);
    const old = ownRow(mockDb.webhookSubscriptions, viewer, id);
    if (old.status === status) throw new ApiFailure("conflict");
    const row = WebhookSubscriptionSchema.parse({ ...old, status, disabledReason: null });
    return {
      row,
      targetType: "webhookSubscription",
      fields: ["status", "disabledReason"],
      apply: () => {
        mockDb.webhookSubscriptions = replaceRow(mockDb.webhookSubscriptions, row);
      },
    };
  }),
  onlineWrite("delete", "/webhook-subscriptions/:id", WEBHOOKS, ({ viewer, id }) => {
    const row = ownRow(mockDb.webhookSubscriptions, viewer, id);
    return {
      row,
      targetType: "webhookSubscription",
      fields: ["deleted"],
      apply: () => {
        mockDb.webhookSubscriptions = mockDb.webhookSubscriptions.filter((x) => x.id !== id);
        mockDb.webhookDeliveries = mockDb.webhookDeliveries.filter((x) => x.subscriptionId !== id);
      },
    };
  }),
];
