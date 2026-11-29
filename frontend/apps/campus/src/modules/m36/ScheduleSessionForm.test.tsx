import { mockDb, TENANT, USER } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { ScheduleSessionForm } from "./ScheduleSessionForm";

function openForm() {
  const tenant = TENANT.riverside;
  const person = mockDb.users.find((u) => u.id === USER.rvAmira)!.personId;
  const staff = mockDb.roleProfiles.find(
    (p) => p.tenantId === tenant && p.personId === person && p.kind === "staff",
  )!;
  const space = mockDb.courseSpaces.find(
    (s) => s.tenantId === tenant && s.staffProfileIds.includes(staff.id),
  )!;
  signInAs({ ...persona(tenant, "teacher"), userId: USER.rvAmira });
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ScheduleSessionForm
        spaces={[space]}
        initialSpaceId={space.id}
        staffId={staff.id}
        admin={false}
        onCancel={vi.fn()}
        onSaved={vi.fn()}
      />
    </AppProviders>,
  );
}

it("disables scheduling offline, checks the interval locally, and associates fixed errors with 422 field paths", async () => {
  let requests = 0;
  const title = "Private session title";
  server.use(
    http.post("*/api/v1/live-sessions", () => {
      requests++;
      return HttpResponse.json(
        {
          error: {
            code: "invalid_request",
            message: title,
            details: [
              { path: "scheduledStart", message: title },
              { path: "hostStaffProfileIds.0", message: title },
            ],
          },
        },
        { status: 422 },
      );
    }),
  );
  openForm();
  const submit = await screen.findByRole("button", { name: "Schedule" });
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  try {
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(submit).toBeDisabled();
    expect(screen.getByText("Scheduling needs a connection")).toBeInTheDocument();
  } finally {
    online.mockRestore();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  }
  const start = screen.getByLabelText("Start time");
  const end = screen.getByLabelText("End time");
  fireEvent.change(screen.getByLabelText("Session title"), { target: { value: title } });
  fireEvent.change(start, { target: { value: "2099-05-02T12:00" } });
  fireEvent.change(end, { target: { value: "2099-05-02T12:00" } });
  fireEvent.click(submit);
  expect(end).toHaveAccessibleDescription("Choose an end time after the start time.");
  expect(requests).toBe(0);
  fireEvent.change(end, { target: { value: "2099-05-02T13:00" } });
  fireEvent.click(submit);
  expect(
    await screen.findByText("Your staff profile cannot host this session."),
  ).toBeInTheDocument();
  expect(start).toHaveAccessibleDescription("Check this field and try again.");
  for (const alert of screen.getAllByRole("alert")) expect(alert).not.toHaveTextContent(title);
  expect(requests).toBe(1);
});
