import { mockDb, resetMockDb, roleId, TENANT } from "@nexus/mocks";
import { createNexusQueryClient, SESSION_STORAGE_KEY } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { MODULES } from "../../app/modules";
import { appRoutes } from "../../app/router";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;
const MEDICAL_PATH = "/trip-medical-summaries";

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

function countRequests(calls: readonly (readonly unknown[])[], path: string): number {
  return calls.filter(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  }).length;
}

function renderWithClient(who: ReturnType<typeof persona>) {
  sessionStorage.setItem(
    SESSION_STORAGE_KEY,
    JSON.stringify({ tenantId: who.tenantId, userId: who.userId }),
  );
  const db = freshDb();
  let activeClient: ReturnType<typeof createNexusQueryClient> | null = null;
  const router = createMemoryRouter(appRoutes(MODULES), { initialEntries: [route] });
  const view = render(
    <AppProviders
      db={db}
      createClient={() => {
        activeClient = createNexusQueryClient({ defaultOptions: { queries: { retry: false } } });
        return activeClient;
      }}
    >
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return {
    ...view,
    getClient: () => {
      if (!activeClient) throw new Error("QueryClient not created");
      return activeClient;
    },
  };
}

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value,
  });
  window.dispatchEvent(new Event(value ? "online" : "offline"));
}

function setupMuseumTrip(options: { leaderIsTeacher: boolean; futureDates?: boolean }) {
  const teacher = persona(TENANT.riverside, "teacher");
  const teacherUser = mockDb.users.find((u) => u.id === teacher.userId)!;
  const teacherProfile = mockDb.roleProfiles.find(
    (p) =>
      p.tenantId === TENANT.riverside && p.personId === teacherUser.personId && p.kind === "staff",
  )!;
  const teacherRole = mockDb.roles.find((r) => r.id === roleId(TENANT.riverside, "teacher"))!;
  if (!teacherRole.permissions.includes("m66.trips.read")) {
    teacherRole.permissions.push("m66.trips.read");
  }
  if (!teacherRole.permissions.includes("m66.rollcall.record")) {
    teacherRole.permissions.push("m66.rollcall.record");
  }

  const trip = mockDb.trips.find(
    (t) => t.tenantId === TENANT.riverside && t.title === "Science museum visit",
  )!;
  trip.status = "confirmed";
  if (options.leaderIsTeacher) {
    const oldLeader = trip.leaderStaffProfileId;
    trip.leaderStaffProfileId = teacherProfile.id;
    trip.staffStaffProfileIds = [
      ...new Set([
        ...trip.staffStaffProfileIds.filter((id) => id !== teacherProfile.id),
        ...(oldLeader !== teacherProfile.id ? [oldLeader] : []),
      ]),
    ];
  } else {
    const admin = persona(TENANT.riverside, "admin");
    const adminUser = mockDb.users.find((u) => u.id === admin.userId)!;
    const otherStaff = mockDb.roleProfiles.find(
      (p) =>
        p.tenantId === TENANT.riverside &&
        p.kind === "staff" &&
        p.status === "active" &&
        p.personId !== teacherUser.personId &&
        p.personId !== adminUser.personId,
    );
    if (otherStaff) trip.leaderStaffProfileId = otherStaff.id;
    trip.staffStaffProfileIds = [
      ...new Set(
        [...trip.staffStaffProfileIds, teacherProfile.id].filter(
          (id) => id !== trip.leaderStaffProfileId,
        ),
      ),
    ];
  }

  const version = mockDb.tripVersions.find(
    (v) => v.tripId === trip.id && v.version === trip.currentVersion,
  )!;
  const now = Date.now();
  const offsetDays = options.futureDates ? 10 : 0;
  const departs = new Date(now + offsetDays * 86_400_000 - 3_600_000).toISOString();
  const returns = new Date(now + (offsetDays + 1) * 86_400_000 + 3_600_000).toISOString();
  version.departsAt = departs;
  version.returnsAt = returns;
  version.itinerary = version.itinerary.map((stop, idx) => ({
    ...stop,
    at: new Date(Date.parse(departs) + (idx + 1) * 600_000).toISOString(),
  }));

  const learnerId = trip.learnerIds[0]!;
  // Ensure exactly one given consent with medicalNoteShared: true for this learner on current version.
  const existing = mockDb.tripConsents.find(
    (c) =>
      c.tripId === trip.id && c.tripVersion === trip.currentVersion && c.learnerId === learnerId,
  );
  for (let i = mockDb.tripConsents.length - 1; i >= 0; i--) {
    const c = mockDb.tripConsents[i]!;
    if (
      c.tripId === trip.id &&
      c.tripVersion === trip.currentVersion &&
      c.learnerId === learnerId
    ) {
      mockDb.tripConsents.splice(i, 1);
    }
  }
  const fallbackPerson = mockDb.people.find((p) => p.tenantId === TENANT.riverside);
  const guardianPersonId =
    existing?.guardianPersonId ??
    mockDb.tripConsents.find((c) => c.tenantId === TENANT.riverside)?.guardianPersonId ??
    fallbackPerson!.id;
  mockDb.tripConsents.push({
    id: `tcon-med-test-${trip.id}`,
    tenantId: TENANT.riverside,
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    learnerId,
    guardianPersonId,
    decision: "given",
    medicalNoteShared: true,
    at: new Date(now - 7_200_000).toISOString(),
    signatureMethod: "portal_click",
    paperFileId: null,
  });

  // Ensure the learner has at least one allergy so severity text is verified.
  if (!mockDb.allergies.some((a) => a.tenantId === TENANT.riverside && a.learnerId === learnerId)) {
    mockDb.allergies.push({
      id: `alg-med-test-${learnerId}`,
      tenantId: TENANT.riverside,
      learnerId,
      allergen: "Peanuts",
      severity: "severe",
      allergenTags: ["peanuts"],
      reaction: "Hives",
      emergencyPlanFileId: null,
      verifiedByStaffProfileId: teacherProfile.id,
      createdAt: new Date(now - 86_400_000).toISOString(),
      updatedAt: new Date(now - 86_400_000).toISOString(),
    });
  }

  const allergen = mockDb.allergies.find(
    (a) => a.tenantId === TENANT.riverside && a.learnerId === learnerId,
  )!;
  return { teacher, trip, allergen };
}

afterEach(() => {
  setOnline(true);
  resetMockDb();
});

describe("M66 MedicalSummarySection", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("loads only on request, shows severity as text, never persists, and clears cache on hide", async () => {
    const { teacher, allergen } = setupMuseumTrip({ leaderIsTeacher: true });
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const { getClient } = renderWithClient(teacher);
      const list = await screen.findByRole("list", { name: "Trips" }, T);
      const card = (await within(list).findByText("Science museum visit", {}, T)).closest("li")!;

      fireEvent.click(within(card).getByRole("button", { name: "Show details" }));
      const showBtn = await within(card).findByRole("button", { name: "Show medical summary" }, T);
      expect(showBtn).toHaveAttribute("aria-expanded", "false");
      expect(requested(fetch.mock.calls, MEDICAL_PATH)).toBe(false);

      fireEvent.click(showBtn);
      await waitFor(() => expect(countRequests(fetch.mock.calls, MEDICAL_PATH)).toBe(1), T);
      expect(await within(card).findByText(allergen.allergen, {}, T)).toBeVisible();
      const expectedSeverity =
        allergen.severity.charAt(0).toUpperCase() + allergen.severity.slice(1);
      expect(within(card).getByText(expectedSeverity)).toBeVisible();
      expect(
        within(card).getByText(
          "Only learners whose guardians agreed to share are listed. Each view is recorded.",
        ),
      ).toBeVisible();

      const queries = getClient()
        .getQueryCache()
        .findAll({
          predicate: (q) => q.queryKey.includes("trip-medical-summaries"),
        });
      expect(queries).toHaveLength(1);
      expect(queries[0]!.meta?.["persist"]).toBe(false);

      const hideBtn = within(card).getByRole("button", { name: "Hide medical summary" });
      expect(hideBtn).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(hideBtn);

      expect(within(card).queryByText(allergen.allergen)).not.toBeInTheDocument();
      await waitFor(
        () =>
          expect(
            getClient()
              .getQueryCache()
              .findAll({
                predicate: (q) => q.queryKey.includes("trip-medical-summaries"),
              }),
          ).toHaveLength(0),
        T,
      );
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows outside-dates message for a trip in the future", async () => {
    const { teacher } = setupMuseumTrip({ leaderIsTeacher: true, futureDates: true });
    renderApp(route, { as: teacher, modules: MODULES });
    const list = await screen.findByRole("list", { name: "Trips" }, T);
    const card = (await within(list).findByText("Science museum visit", {}, T)).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));
    fireEvent.click(await within(card).findByRole("button", { name: "Show medical summary" }, T));
    expect(
      await within(card).findByText("Available only on the trip's dates", {}, T),
    ).toBeVisible();
  });

  it("hides the button and sends no request for non-leader trip staff and admin", async () => {
    const { teacher } = setupMuseumTrip({ leaderIsTeacher: false });
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const first = renderApp(route, { as: teacher, modules: MODULES });
      const staffList = await screen.findByRole("list", { name: "Trips" }, T);
      const staffCard = (await within(staffList).findByText("Science museum visit", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(within(staffCard).getByRole("button", { name: "Show details" }));
      await within(staffCard).findByRole("list", { name: "Roll calls" }, T);
      expect(
        within(staffCard).queryByRole("button", { name: "Show medical summary" }),
      ).not.toBeInTheDocument();
      expect(requested(fetch.mock.calls, MEDICAL_PATH)).toBe(false);
      first.unmount();

      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      const adminList = await screen.findByRole("list", { name: "Trips" }, T);
      const adminCard = (await within(adminList).findByText("Science museum visit", {}, T)).closest(
        "li",
      )!;
      fireEvent.click(within(adminCard).getByRole("button", { name: "Show details" }));
      await within(adminCard).findByRole("list", { name: "Roll calls" }, T);
      expect(
        within(adminCard).queryByRole("button", { name: "Show medical summary" }),
      ).not.toBeInTheDocument();
      expect(requested(fetch.mock.calls, MEDICAL_PATH)).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("disables the button while offline", async () => {
    const { teacher } = setupMuseumTrip({ leaderIsTeacher: true });
    renderApp(route, { as: teacher, modules: MODULES });
    const list = await screen.findByRole("list", { name: "Trips" }, T);
    const card = (await within(list).findByText("Science museum visit", {}, T)).closest("li")!;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));
    const showBtn = await within(card).findByRole("button", { name: "Show medical summary" }, T);
    expect(showBtn).toBeEnabled();

    setOnline(false);
    await waitFor(() => expect(showBtn).toBeDisabled(), T);
  });
});
