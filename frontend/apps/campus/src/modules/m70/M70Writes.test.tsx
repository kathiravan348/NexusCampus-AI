import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { http, HttpResponse } from "msw";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createNexusQueryClient } from "@nexus/services";
import { AppProviders } from "../../App";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp, signInAs } from "../../test/renderApp";

import { AlumniTab } from "./AlumniTab";
import { EventsTab } from "./EventsTab";
import { FundraisingTab } from "./FundraisingTab";
import { DonationsTab } from "./DonationsTab";
import { AiOutreachTab } from "./AiOutreachTab";

const T = { timeout: 5000 };
const route = "/campus/alumni";

afterEach(() => resetMockDb());
beforeAll(async () => {
  await MODULES.find((m) => m.moduleId === "M70")?.load();
}, 20000);

async function dialog(name: string, scope = screen) {
  fireEvent.click(await scope.findByRole("button", { name }, T));
  return within(await screen.findByRole("dialog", { name }, T));
}

function change(scope: ReturnType<typeof within>, name: string, value: string) {
  fireEvent.change(scope.getByLabelText(name), { target: { value } });
}

describe("M70 alumni writes", () => {
  it("adds alumni, changes consent and confirms deceased status", async () => {
    const learner = mockDb.learners.find(
      (l) => l.tenantId === TENANT.northbridge && !mockDb.alumni.some((a) => a.learnerId === l.id),
    )!;
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const form = await dialog("Add alumnus");
    await waitFor(
      () =>
        expect(
          form.getByLabelText("Learner").querySelector('option[value="' + learner.id + '"]'),
        ).not.toBeNull(),
      T,
    );
    change(form, "Learner", learner.id);
    change(form, "Name", "Test Alumnus");
    change(form, "Graduation year", "2020");
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    const card = within((await screen.findByText("Test Alumnus", {}, T)).closest("li")!);
    const duplicate = await dialog("Add alumnus");
    await waitFor(
      () =>
        expect(
          duplicate.getByLabelText("Learner").querySelector('option[value="' + learner.id + '"]'),
        ).not.toBeNull(),
      T,
    );
    change(duplicate, "Learner", learner.id);
    change(duplicate, "Name", "Test Alumnus");
    change(duplicate, "Graduation year", "2020");
    fireEvent.click(duplicate.getByRole("button", { name: "Save" }));
    expect(await duplicate.findByText("This learner is already an alumnus", {}, T)).toBeVisible();
    fireEvent.click(duplicate.getByRole("button", { name: "Cancel" }));
    for (const action of ["Record consent to contact", "Withdraw consent", "Mark deceased"]) {
      fireEvent.click(await card.findByRole("button", { name: action }, T));
      const confirm = within(await screen.findByRole("dialog", { name: action }, T));
      fireEvent.click(confirm.getByRole("button", { name: "Confirm" }));
      await waitFor(
        () => expect(screen.queryByRole("dialog", { name: action })).not.toBeInTheDocument(),
        T,
      );
      if (action === "Record consent to contact")
        expect(await card.findByText("Agreed to contact", {}, T)).toBeVisible();
      if (action === "Withdraw consent")
        expect(await card.findByText("No contact", {}, T)).toBeVisible();
    }
    expect(await card.findByText("Deceased", {}, T)).toBeVisible();
    expect(card.queryByRole("button", { name: "Reactivate" })).not.toBeInTheDocument();
    for (const region of screen.getAllByRole("status"))
      expect(region).not.toHaveTextContent("Test Alumnus");
  });

  it("validates venue, creates an online event and advances its status", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Events" }, T));
    const form = await dialog("Add event");
    change(form, "Title", "Test webinar");
    change(form, "Starts (UTC)", "2027-01-01T10:00");
    change(form, "Ends (UTC)", "2027-01-01T11:00");
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(await form.findByText("Enter a valid value", {}, T)).toBeVisible();
    change(form, "Mode", "online");
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    const card = within((await screen.findByText("Test webinar", {}, T)).closest("li")!);
    for (const action of ["Publish", "Complete"]) {
      fireEvent.click(await card.findByRole("button", { name: action }, T));
      fireEvent.click(
        within(await screen.findByRole("dialog", { name: action }, T)).getByRole("button", {
          name: "Confirm",
        }),
      );
      await waitFor(
        () => expect(screen.queryByRole("dialog", { name: action })).not.toBeInTheDocument(),
        T,
      );
    }
    expect(await card.findByText("Completed", {}, T)).toBeVisible();
    const inPerson = await dialog("Add event");
    change(inPerson, "Title", "Test meeting");
    change(inPerson, "Starts (UTC)", "2027-01-02T10:00");
    change(inPerson, "Ends (UTC)", "2027-01-02T11:00");
    change(inPerson, "Venue", "Hall");
    fireEvent.click(inPerson.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Test meeting", {}, T)).toBeVisible();
  });

  it("disables every mounted write control offline and sends no writes", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    signInAs(persona(TENANT.northbridge, "admin"));
    try {
      render(
        <AppProviders
          db={freshDb()}
          createClient={() =>
            createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <AlumniTab canReadPrograms />
          <EventsTab />
          <FundraisingTab />
          <DonationsTab />
          <AiOutreachTab />
        </AppProviders>,
      );
      await within(await screen.findByRole("list", { name: "Alumni" }, T)).findByText(
        "Jordan Lee",
        {},
        T,
      );
      await screen.findByText("Winter alumni reunion", {}, T);
      await within(await screen.findByRole("list", { name: "Endowment funds" }, T)).findByText(
        "Library endowment",
        {},
        T,
      );
      await screen.findByText("Receipt AL-RC-NB-001", {}, T);
      await screen.findByText("Recent graduates", {}, T);
      fetchSpy.mockClear();
      online.mockReturnValue(false);
      act(() => window.dispatchEvent(new Event("offline")));
      const controls = screen.getAllByRole("button", {
        name: /^(Add|Edit|Record|Withdraw|Mark|Reactivate|Unsubscribe|Publish|Complete|Cancel event|Make live|Close campaign|Refund|Accept|Dismiss|Reject)/,
      });
      for (const button of controls) {
        expect(button).toBeDisabled();
        fireEvent.click(button);
      }
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
      expect(
        fetchSpy.mock.calls.filter(([request, init]) =>
          ["POST", "PATCH"].includes(
            request instanceof Request ? request.method : (init?.method ?? ""),
          ),
        ),
      ).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("keeps read access but hides every write without either manage permission", async () => {
    const admin = persona(TENANT.northbridge, "admin");
    const response = await fetch("http://localhost/api/v1/me", {
      headers: { "X-Nexus-Tenant": admin.tenantId, "X-Nexus-User": admin.userId },
    });
    const me = (await response.json()) as { permissions: string[] };
    server.use(
      http.get("*/api/v1/me", () =>
        HttpResponse.json({
          ...me,
          permissions: me.permissions.filter(
            (p) => p !== "m70.alumni.manage" && p !== "m70.donation.manage",
          ),
        }),
      ),
    );
    renderApp(route, { as: admin, modules: MODULES });
    await screen.findByText("Jordan Lee", {}, T);
    const writeButtons =
      /add|create|edit|delete|save|submit|approve|reject|accept|dismiss|decide|send|refund/i;
    expect(screen.queryByRole("button", { name: writeButtons })).not.toBeInTheDocument();
    for (const [tab, list] of [
      ["Events", "Events"],
      ["Fundraising", "Endowment funds"],
      ["AI outreach", "Donor segments"],
    ] as const) {
      fireEvent.mouseDown(screen.getByRole("tab", { name: tab }));
      await screen.findByRole("list", { name: list }, T);
      expect(screen.queryByRole("button", { name: writeButtons })).not.toBeInTheDocument();
    }
  });

  it("hides write controls from teachers", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: /add|create|edit|delete|save|submit|approve|reject|accept|dismiss|decide|send|refund/i,
      }),
    ).not.toBeInTheDocument();
  });
});
