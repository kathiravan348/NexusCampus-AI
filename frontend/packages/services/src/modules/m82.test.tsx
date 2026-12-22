import { TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  useCertifications,
  useResidencyReport,
  useServiceStatus,
  useStatusIncidents,
  useSubProcessors,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

const useTrust = () => ({
  status: useServiceStatus(),
  incidents: useStatusIncidents({ status: "resolved" }),
  certifications: useCertifications(),
  subProcessors: useSubProcessors(),
  report: useResidencyReport(),
});
const wait = { timeout: 5000 };

it("loads the public pages while signed out, without sending who is asking", async () => {
  const requests = vi.spyOn(globalThis, "fetch");
  const { result } = renderHook(useTrust, { wrapper: wrapper({ db: freshDb() }) });
  await waitFor(() => {
    expect(result.current.status.data?.overall).toBe("degraded");
    expect(result.current.incidents.data?.items.every((r) => r.status === "resolved")).toBe(true);
    expect(result.current.certifications.data?.total).toBe(5);
    expect(result.current.subProcessors.data?.total).toBe(4);
  }, wait);
  expect(result.current.report.fetchStatus).toBe("idle");
  const trust = requests.mock.calls.filter(([url]) => String(url).includes("/trust/"));
  expect(trust).toHaveLength(4);
  for (const [, init] of trust) {
    expect(init?.credentials).toBe("omit");
    expect(init?.headers).toBeUndefined();
  }
});

it("loads the residency report of the admin's own tenant", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(useTrust, { wrapper: wrapper({ db: freshDb() }) });
  await waitFor(() => {
    expect(result.current.report.data?.tenantId).toBe(TENANT.riverside);
  }, wait);
});
