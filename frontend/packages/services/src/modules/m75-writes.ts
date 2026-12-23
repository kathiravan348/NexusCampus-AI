import {
  ApiClientSchema,
  ApiClientSecretIssuedSchema,
  PermissionSchema,
  WebhookSecretIssuedSchema,
  WebhookSubscriptionSchema,
  type ApiClientInput,
  type ApiClientStatusInput,
  type WebhookInput,
  type WebhookStatusInput,
} from "@nexus/contracts";
import { z } from "zod";
import { queryKeys, type KeyScope } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";
import { useOnlineWrite } from "./online-write";

/**
 * M75 API clients and webhooks (NEX-766, D270): online only. A secret is only in the answer of the call that made it:
 * read it from `mutateAsync`, then call `reset`, so nothing keeps it.
 */
const clients = (s: KeyScope) => queryKeys.m75.apiClients(s, null).slice(0, -1);
const webhooks = (s: KeyScope) => queryKeys.m75.webhooks(s, null).slice(0, -1);
const deliveries = (s: KeyScope) => queryKeys.m75.webhookDeliveries(s, null).slice(0, -1);
const at = (list: string, id: string, action = "") => `/${list}/${encodeURIComponent(id)}${action}`;

interface Change<T> {
  readonly id: string;
  readonly input: T;
}

/** The rights that the viewer may give to an API client. */
export function useApiClientScopes(enabled: boolean) {
  return useScopedQuery(
    (s) => queryKeys.m75.apiClientScopes(s),
    (c, signal) => c.get("/api-client-scopes", z.array(PermissionSchema), undefined, { signal }),
    enabled,
    NO_PERSIST,
  );
}

export const useCreateApiClient = () =>
  useOnlineWrite(
    "POST",
    (body: ApiClientInput) => ({ path: "/api-clients", body }),
    ApiClientSecretIssuedSchema,
    [clients],
  );

export const useRotateApiClientSecret = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at("api-clients", id, "/secret") }),
    ApiClientSecretIssuedSchema,
    [clients],
  );

export const useSetApiClientStatus = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<ApiClientStatusInput>) => ({
      path: at("api-clients", id, "/status"),
      body: input,
    }),
    ApiClientSchema,
    [clients],
  );

export const useCreateWebhook = () =>
  useOnlineWrite(
    "POST",
    (body: WebhookInput) => ({ path: "/webhook-subscriptions", body }),
    WebhookSecretIssuedSchema,
    [webhooks],
  );

export const useRotateWebhookSecret = () =>
  useOnlineWrite(
    "POST",
    (id: string) => ({ path: at("webhook-subscriptions", id, "/secret") }),
    WebhookSecretIssuedSchema,
    [webhooks],
  );

export const useSetWebhookStatus = () =>
  useOnlineWrite(
    "POST",
    ({ id, input }: Change<WebhookStatusInput>) => ({
      path: at("webhook-subscriptions", id, "/status"),
      body: input,
    }),
    WebhookSubscriptionSchema,
    [webhooks],
  );

export const useDeleteWebhook = () =>
  useOnlineWrite(
    "DELETE",
    (id: string) => ({ path: at("webhook-subscriptions", id) }),
    WebhookSubscriptionSchema,
    [webhooks, deliveries],
  );
