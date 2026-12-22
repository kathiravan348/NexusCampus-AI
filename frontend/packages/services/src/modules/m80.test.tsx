import { IOT_DEVICE, TENANT, USER, resetMockDb } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  useIotAccessEvents,
  useIotDeviceIdentities,
  useIotDevices,
  useIotEnergyMeters,
  useIotEnergySuggestions,
  useIotReadings,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

it("loads every M80 list with its filters", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const { result } = renderHook(
    () => ({
      devices: useIotDevices({ kind: "energy_meter" }),
      identities: useIotDeviceIdentities({ deviceId: IOT_DEVICE.rvGateReader }),
      readings: useIotReadings({ metric: "energy_kwh" }),
      meters: useIotEnergyMeters(),
      events: useIotAccessEvents({ outcome: "denied" }),
      suggestions: useIotEnergySuggestions({ decision: "pending" }),
    }),
    { wrapper: wrapper({ db: freshDb() }) },
  );
  await waitFor(
    () => {
      const r = result.current;
      expect(r.devices.data?.total).toBe(2);
      expect(r.identities.data?.total).toBe(1);
      expect(r.readings.data?.total).toBe(3);
      expect(r.meters.data?.total).toBe(2);
      expect(r.events.data?.total).toBe(1);
      expect(r.suggestions.data?.total).toBe(1);
    },
    { timeout: 5000 },
  );
});
