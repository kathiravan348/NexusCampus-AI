import {
  CAMPUS,
  CLINIC_VISIT,
  EMERGENCY_EVENT,
  HEALTH_INCIDENT,
  LEARNER,
  MEDICATION_ORDER,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAddAllergy,
  useAddImmunisation,
  useAddMedicationOrder,
  useAllergies,
  useClinicVisit,
  useClinicVisits,
  useCloseClinicVisit,
  useEndMedicationOrder,
  useHealthIncident,
  useHealthIncidents,
  useImmunisations,
  useMedicationAdministrations,
  useMedicationOrders,
  useOpenClinicVisit,
  useRecordDose,
  useReportHealthIncident,
  useUpdateAllergy,
  useUploadHealthFile,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

describe("M61 hooks", () => {
  it("loads visits, allergies, immunisations, incidents, orders and doses", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        visits: useClinicVisits(),
        staffVisits: useClinicVisits({ patientKind: "staff" }),
        visit: useClinicVisit(CLINIC_VISIT.rvOliverStorm),
        allergies: useAllergies({ severity: "anaphylaxis" }),
        immunisations: useImmunisations({ learnerId: LEARNER.rvOliver }),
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

  it("queues visit opens, closes and doses and replays each once when online", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.flatMap(([request, init]) => {
        const method = init?.method ?? (request instanceof Request ? request.method : "GET");
        if (method !== "POST") return [];
        const url = request instanceof Request ? request.url : String(request);
        return [new URL(url, window.location.href).pathname];
      });
    const { result } = renderHook(
      () => ({
        prior: useClinicVisit(CLINIC_VISIT.rvOliverStorm),
        openVisits: useClinicVisits({ open: true }),
        visits: useClinicVisits(),
        doses: useMedicationAdministrations(MEDICATION_ORDER.rvMiaInhaler),
        open: useOpenClinicVisit(),
        close: useCloseClinicVisit(),
        dose: useRecordDose(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    const wait = { timeout: 5000 };
    await waitFor(() => {
      expect(result.current.prior.data).toBeDefined();
      expect(result.current.visits.data?.total).toBe(2);
      expect(result.current.doses.data?.total).toBe(2);
    }, wait);

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const reconnect = () => {
      online.mockReturnValue(true);
      window.dispatchEvent(new Event("online"));
    };
    const clientId = crypto.randomUUID();
    const doseClientId = crypto.randomUUID();

    await act(async () => {
      expect(
        await result.current.open.mutateAsync({
          clientId,
          deviceId: null,
          campusId: CAMPUS.riversideNorth,
          patientKind: "learner",
          patientRefId: result.current.prior.data!.patientRefId,
          arrivedAt: "2026-10-21T09:00:00Z",
          complaint: "Clinic visit queued offline",
        }),
      ).toMatchObject({ queued: true });
      expect(
        await result.current.dose.mutateAsync({
          clientId: doseClientId,
          deviceId: null,
          orderId: MEDICATION_ORDER.rvMiaInhaler,
          givenAt: "2026-10-21T09:40:00Z",
          outcome: "given",
          note: null,
        }),
      ).toMatchObject({ queued: true });
    });
    expect(result.current.visits.data?.total).toBe(2);
    expect(result.current.doses.data?.total).toBe(2);
    expect(posts()).toEqual([]);
    reconnect();
    await waitFor(() => {
      expect(
        result.current.openVisits.data?.items.filter((row) => row.clientId === clientId),
      ).toHaveLength(1);
      expect(result.current.doses.data?.total).toBe(3);
      expect(
        result.current.doses.data?.items.filter((row) => row.clientId === doseClientId),
      ).toHaveLength(1);
    }, wait);

    online.mockReturnValue(false);
    const visitId = result.current.openVisits.data!.items.find(
      (row) => row.clientId === clientId,
    )!.id;
    await act(async () => {
      expect(
        await result.current.close.mutateAsync({
          visitId,
          input: {
            leftAt: "2026-10-21T09:30:00Z",
            assessment: null,
            outcome: "rested",
            guardianNotifiedAt: null,
          },
        }),
      ).toMatchObject({ queued: true });
    });
    expect(result.current.openVisits.data?.items.some((row) => row.id === visitId)).toBe(true);
    reconnect();
    await waitFor(() => {
      expect(result.current.openVisits.data?.items.some((row) => row.id === visitId)).toBe(false);
      expect(result.current.visits.data?.items.find((row) => row.id === visitId)?.outcome).toBe(
        "rested",
      );
      expect(result.current.visits.data?.total).toBe(3);
      expect(result.current.doses.data?.total).toBe(3);
    }, wait);
    expect(posts().sort()).toEqual([
      "/api/v1/clinic-visits",
      `/api/v1/clinic-visits/${visitId}/close`,
      "/api/v1/medication-administrations",
    ]);
  });

  it("refuses online-only care writes offline and refreshes the relevant lists after saving", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        allergies: useAllergies({ learnerId: LEARNER.rvOliver }),
        immunisations: useImmunisations({ learnerId: LEARNER.rvOliver }),
        incidents: useHealthIncidents({ learnerId: LEARNER.rvOliver }),
        addAllergy: useAddAllergy(),
        updateAllergy: useUpdateAllergy(),
        addImmunisation: useAddImmunisation(),
        reportIncident: useReportHealthIncident(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    const allergy = {
      allergen: "Example allergen",
      allergenTags: [],
      severity: "mild" as const,
      reaction: null,
      emergencyPlanFileId: null,
    };
    const immunisation = {
      learnerId: LEARNER.rvOliver,
      vaccine: "Example vaccine",
      doseNumber: 1,
      givenOn: "2026-10-21",
      source: "clinic" as const,
      evidenceFileId: null,
    };
    const incident = {
      learnerId: LEARNER.rvOliver,
      campusId: CAMPUS.riversideNorth,
      occurredAt: "2026-10-21T09:00:00Z",
      place: "Clinic",
      description: "Example incident",
      injury: "none" as const,
      guardianNotifiedAt: null,
      clinicVisitId: null,
      emergencyEventId: null,
    };
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => {
      await expect(
        result.current.addAllergy.mutateAsync({ ...allergy, learnerId: LEARNER.rvOliver }),
      ).rejects.toThrow("Connect to save");
      await expect(
        result.current.updateAllergy.mutateAsync({ allergyId: "unused", input: allergy }),
      ).rejects.toThrow("Connect to save");
      await expect(result.current.addImmunisation.mutateAsync(immunisation)).rejects.toThrow(
        "Connect to save",
      );
      await expect(result.current.reportIncident.mutateAsync(incident)).rejects.toThrow(
        "Connect to save",
      );
    });
    online.mockReturnValue(true);
    await act(async () => {
      const created = await result.current.addAllergy.mutateAsync({
        ...allergy,
        learnerId: LEARNER.rvOliver,
      });
      await result.current.updateAllergy.mutateAsync({
        allergyId: created.id,
        input: { ...allergy, severity: "moderate" },
      });
      await result.current.addImmunisation.mutateAsync(immunisation);
      await result.current.reportIncident.mutateAsync(incident);
    });
    await waitFor(
      () => {
        expect(result.current.allergies.data?.items).toContainEqual(
          expect.objectContaining({ severity: "moderate" }),
        );
        expect(result.current.immunisations.data?.items).toContainEqual(
          expect.objectContaining(immunisation),
        );
        expect(result.current.incidents.data?.items).toContainEqual(
          expect.objectContaining(incident),
        );
      },
      { timeout: 5000 },
    );
  });

  it("refuses medication order writes offline, posts to expected paths, and invalidates order lists", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { result } = renderHook(
      () => ({
        orders: useMedicationOrders({ active: true }),
        addOrder: useAddMedicationOrder(),
        endOrder: useEndMedicationOrder(),
        upload: useUploadHealthFile(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    const wait = { timeout: 5000 };
    await waitFor(() => expect(result.current.orders.data?.items).toBeDefined(), wait);

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Dublin",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => {
      await expect(
        result.current.addOrder.mutateAsync({
          learnerId: LEARNER.rvOliver,
          name: "Salbutamol",
          dose: "2 puffs",
          route: "inhaled",
          schedule: "as_needed",
          instructions: "Use before sport",
          startsOn: today,
          endsOn: null,
          consentFileId: "placeholder-file-id",
          storedAt: "Health office",
        }),
      ).rejects.toThrow("Connect to save");
      await expect(
        result.current.endOrder.mutateAsync({
          orderId: MEDICATION_ORDER.rvMiaInhaler,
          input: { endsOn: today },
        }),
      ).rejects.toThrow("Connect to save");
    });

    online.mockReturnValue(true);
    fetchSpy.mockClear();
    let consentFileId = "";
    await act(async () => {
      const uploaded = await result.current.upload.mutateAsync({
        file: new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], { type: "application/pdf" }),
        learnerId: LEARNER.rvOliver,
        purpose: "medication_consent",
      });
      consentFileId = uploaded.id;
    });
    const orderInput = {
      learnerId: LEARNER.rvOliver,
      name: "Salbutamol",
      dose: "2 puffs",
      route: "inhaled" as const,
      schedule: "as_needed" as const,
      instructions: "Use before sport",
      startsOn: today,
      endsOn: null,
      consentFileId,
      storedAt: "Health office",
    };
    let createdId = "";
    await act(async () => {
      const created = await result.current.addOrder.mutateAsync(orderInput);
      createdId = created.id;
    });
    await waitFor(() => {
      expect(result.current.orders.data?.items).toContainEqual(
        expect.objectContaining({ id: createdId, name: "Salbutamol" }),
      );
    }, wait);
    await act(async () => {
      await result.current.endOrder.mutateAsync({
        orderId: createdId,
        input: { endsOn: today },
      });
    });
    await waitFor(() => {
      expect(result.current.orders.data?.items).toContainEqual(
        expect.objectContaining({ id: createdId, endsOn: today }),
      );
    }, wait);
    const posts = fetchSpy.mock.calls.flatMap(([req, init]) => {
      const method = init?.method ?? (req instanceof Request ? req.method : "GET");
      if (method !== "POST") return [];
      const url = req instanceof Request ? req.url : String(req);
      return [new URL(url, window.location.href).pathname];
    });
    expect(posts).toContain("/api/v1/medication-orders");
    expect(posts).toContain(`/api/v1/medication-orders/${createdId}/end`);
  });
});
