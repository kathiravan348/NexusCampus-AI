import type { GateLogEntryInput } from "@nexus/contracts";
import {
  mockDb,
  CAMPUS,
  GATE,
  GATE_RESTRICTION,
  TENANT,
  USER,
  VISITOR_PASS,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useCheckInVisitor,
  useCreateVisitorPass,
  useGateRegister,
  useGateLog,
  useGateLogEntry,
  useGateRestriction,
  useGateRestrictions,
  useRecordGateEntry,
  useVisitorPass,
  useVisitorPasses,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

const admin = { ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert };
const wait = { timeout: 5000 };

describe("M60 hooks", () => {
  it("reads every register page for the signed-in tenant", async () => {
    signInAs(admin);
    const entries = mockDb.gateLogEntries;
    const source = entries.find((e) => e.tenantId === admin.tenantId)!;
    for (let i = 0; i < 201; i++) entries.push({ ...source, id: "extra-" + i });
    const { result } = renderHook(() => useGateRegister(), { wrapper: wrapper({ db: freshDb() }) });
    const rows = await result.current({}, new AbortController().signal);
    expect(rows).toHaveLength(entries.filter((e) => e.tenantId === admin.tenantId).length);
    expect(rows.every((e) => e.tenantId === admin.tenantId)).toBe(true);
  });
  it("loads visitor passes, the gate log and gate restrictions with filters", async () => {
    signInAs(admin);
    const { result } = renderHook(
      () => {
        const passes = useVisitorPasses();
        const gate = useGateLog();
        const firstEntryId = gate.data?.items[0]?.id ?? null;
        return {
          passes,
          inside: useVisitorPasses({ status: "checked_in" }),
          pass: useVisitorPass(VISITOR_PASS.nbOfficialInside),
          gate,
          byGate: useGateLog({ gateId: GATE.northbridge, subjectKind: "visitor" }),
          entry: useGateLogEntry(firstEntryId),
          restrictions: useGateRestrictions(),
          active: useGateRestrictions({ active: true }),
          restriction: useGateRestriction(GATE_RESTRICTION.nbDenyEntry),
          idle: useVisitorPass(null),
        };
      },
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const r = result.current;
      expect(r.passes.data?.items.length).toBeGreaterThan(1);
      expect(r.inside.data?.items.map((p) => p.id)).toEqual([VISITOR_PASS.nbOfficialInside]);
      expect(r.pass.data?.status).toBe("checked_in");
      expect(r.gate.data?.items.length).toBeGreaterThan(0);
      expect(r.byGate.data?.items.every((e) => e.subjectKind === "visitor")).toBe(true);
      expect(r.entry.data?.id).toBe(r.gate.data?.items[0]?.id);
      expect(r.restrictions.data?.total).toBe(2);
      expect(r.active.data?.items.map((x) => x.id)).toEqual([GATE_RESTRICTION.nbDenyEntry]);
      expect(r.restriction.data?.kind).toBe("deny_entry");
    }, wait);
    expect(result.current.idle.fetchStatus).toBe("idle");
  });

  it("creates a pass and refreshes its list and detail after check-in", async () => {
    signInAs(admin);
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => ({
        list: useVisitorPasses({ status: "pre_registered" }),
        detail: useVisitorPass(id),
        create: useCreateVisitorPass(),
        checkIn: useCheckInVisitor(),
      }),
      { initialProps: { id: null as string | null }, wrapper: wrapper({ db: freshDb() }) },
    );
    const body = {
      campusId: CAMPUS.northbridge,
      visitorName: "Hook Test Guest",
      visitorPhone: null,
      organisation: null,
      kind: "guest",
      purpose: "Campus tour",
      hostStaffProfileId: null,
      expectedFrom: "2026-12-18T04:00:00Z",
      expectedTo: "2026-12-18T10:00:00Z",
    } as const;
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true), wait);

    let id = "";
    await act(async () => {
      id = (await result.current.create.mutateAsync(body)).id;
    });
    rerender({ id });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("pre_registered");
      expect(result.current.list.data?.items.map((pass) => pass.id)).toContain(id);
    }, wait);
    await act(async () => {
      await result.current.checkIn.mutateAsync({
        passId: id,
        input: { idDocumentKind: "passport", idDocumentLast4: "4K2P", badgeNumber: null },
      });
    });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("checked_in");
      expect(result.current.list.data?.items.map((pass) => pass.id)).not.toContain(id);
    }, wait);

    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await act(async () => {
      await expect(result.current.create.mutateAsync(body)).rejects.toThrow("Connect to save");
    });
  }, 20_000);

  it("queues a gate entry offline and sends it exactly once when online", async () => {
    signInAs(admin);
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    const requests = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      requests.mock.calls.filter(
        ([request, init]) =>
          (init?.method ?? (request instanceof Request ? request.method : null)) === "POST",
      );
    const input: GateLogEntryInput = {
      clientId: globalThis.crypto.randomUUID(),
      campusId: CAMPUS.northbridge,
      gateId: GATE.northbridge,
      at: new Date().toISOString(),
      direction: "in",
      subjectKind: "vehicle",
      subjectRefId: null,
      vehiclePlate: "TN 09 AB 1234",
      method: "manual",
      correctsEntryId: null,
      deviceId: "demo-gate-device",
    };
    const { result } = renderHook(() => ({ gate: useGateLog(), record: useRecordGateEntry() }), {
      wrapper: wrapper({ db: freshDb() }),
    });
    await waitFor(() => expect(result.current.gate.isSuccess).toBe(true), wait);

    online.mockReturnValue(false);
    await act(async () => {
      expect(await result.current.record.mutateAsync(input)).toMatchObject({ queued: true });
    });
    expect(posts()).toHaveLength(0);

    online.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => {
      expect(
        result.current.gate.data?.items.filter((row) => row.clientId === input.clientId),
      ).toHaveLength(1);
    }, wait);
    expect(posts()).toHaveLength(1);
  }, 20_000);
});
