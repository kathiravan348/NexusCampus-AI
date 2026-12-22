import { HUB_CONNECTION, HUB_WEBHOOK, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  useApiClients,
  useIntegrationConnections,
  useMappingSets,
  useMappingSuggestions,
  useSyncJobs,
  useWebhookDeliveries,
  useWebhookSubscriptions,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M75 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      connections: useIntegrationConnections(),
      jobs: useSyncJobs({ status: "failed" }),
      mappings: useMappingSets({ connectionId: HUB_CONNECTION.rvRoster }),
      suggestions: useMappingSuggestions({ decision: "pending" }),
      clients: useApiClients({ status: "active" }),
      webhooks: useWebhookSubscriptions(),
      deliveries: useWebhookDeliveries({ subscriptionId: HUB_WEBHOOK.rvActive }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.connections.data?.total).toBe(2);
      expect(r.jobs.data?.total).toBe(1);
      expect(r.mappings.data?.total).toBe(1);
      expect(r.suggestions.data?.total).toBe(1);
      expect(r.clients.data?.total).toBe(1);
      expect(r.webhooks.data?.total).toBe(2);
      expect(r.deliveries.data?.items.length).toBeGreaterThan(0);
    },
    { timeout: 5000 },
  );
});
