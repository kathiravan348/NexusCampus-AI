import { mockDb, TENANT, USER } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const who = { ...persona(TENANT.riverside, "teacher"), userId: USER.rvAmira };
const route = "/teaching/live";
function rows() {
  const ended = mockDb.liveSessions.find(
    (s) => s.tenantId === who.tenantId && s.status === "ended",
  )!;
  mockDb.liveSessions.push({
    ...ended,
    id: "upcoming-live-class",
    title: "Upcoming lesson",
    status: "scheduled",
    actualStart: null,
    actualEnd: null,
    recordingEnabled: true,
    scheduledStart: "2099-06-01T10:00:00Z",
    scheduledEnd: "2099-06-01T11:00:00Z",
  });
  return ended;
}

it("recovers from a failed read and shows upcoming sessions before ended sessions in the selected space", async () => {
  const ended = rows();
  server.use(
    http.get(
      "*/api/v1/live-sessions",
      () =>
        HttpResponse.json({ error: { code: "internal", message: "Unavailable" } }, { status: 500 }),
      { once: true },
    ),
  );
  renderApp(route, { as: who, modules: MODULES });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  fireEvent.change(await screen.findByLabelText("Course space"), {
    target: { value: ended.courseSpaceId },
  });
  const upcoming = await screen.findByRole("button", { name: "Upcoming lesson" });
  const past = await screen.findByRole("button", { name: ended.title });
  expect(upcoming.compareDocumentPosition(past) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const row = within(upcoming.closest("li")!);
  expect(row.getByText("Recorded")).toBeInTheDocument();
  expect(row.getByText("Scheduled")).toBeInTheDocument();
});

it("restores the signed-in viewer's cached list and last sync time offline", async () => {
  const ended = rows();
  const db = freshDb();
  const view = renderApp(route, { as: who, modules: MODULES, db });
  expect(await screen.findByRole("button", { name: ended.title })).toBeInTheDocument();
  await waitFor(
    async () => {
      const cache = await getCached(
        db,
        { tenantId: who.tenantId, userId: who.userId },
        PERSIST_CACHE_KEY,
      );
      expect(JSON.stringify(cache?.data) ?? "").toContain("upcoming-live-class");
    },
    { timeout: 4000 },
  );
  view.unmount();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  try {
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByRole("button", { name: "Upcoming lesson" })).toBeInTheDocument();
    expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
  } finally {
    online.mockRestore();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  }
});
