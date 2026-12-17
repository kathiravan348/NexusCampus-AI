import {
  CLINIC_VISIT,
  EMERGENCY_EVENT,
  HEALTH_INCIDENT,
  LEARNER,
  MEDICATION_ORDER,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useAllergies,
  useClinicVisit,
  useClinicVisits,
  useHealthIncident,
  useHealthIncidents,
  useImmunisations,
  useMedicationAdministrations,
  useMedicationOrders,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M61 hooks", () => {
  it("loads visits, allergies, immunisations, incidents, orders and doses", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        visits: useClinicVisits(),
        staffVisits: useClinicVisits({ patientKind: "staff" }),
        visit: useClinicVisit(CLINIC_VISIT.rvOliverStorm),
        allergies: useAllergies({ severity: "anaphylaxis" }),
        immunisations: useImmunisations(LEARNER.rvOliver),
        incidents: useHealthIncidents({ emergencyEventId: EMERGENCY_EVENT.rvStorm }),
        incident: useHealthIncident(HEALTH_INCIDENT.rvOliverStorm),
        orders: useMedicationOrders({ active: true }),
        doses: useMedicationAdministrations(MEDICATION_ORDER.rvMiaInhaler),
        idle: useClinicVisit(null),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.visits.data?.total).toBe(2);
        expect(r.staffVisits.data?.items[0]?.patientKind).toBe("staff");
        expect(r.visit.data?.outcome).toBe("sent_home");
        expect(r.allergies.data?.items[0]?.learnerId).toBe(LEARNER.rvLeo);
        expect(r.immunisations.data?.total).toBe(0);
        expect(r.incidents.data?.items.map((i) => i.id)).toEqual([HEALTH_INCIDENT.rvOliverStorm]);
        expect(r.incident.data?.injury).toBe("minor");
        expect(r.orders.data?.items.map((o) => o.id)).toEqual([MEDICATION_ORDER.rvMiaInhaler]);
        expect(r.doses.data?.total).toBe(2);
      },
      { timeout: 5000 },
    );
    expect(result.current.idle.fetchStatus).toBe("idle");
  });
});
