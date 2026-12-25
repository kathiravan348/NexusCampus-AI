import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, within, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

it("creates an application from an enquiry and opens the waitlist decision", async () => {
  const tenant = TENANT.littleSteps;
  const lead = mockDb.enquiries.find((r) => r.tenantId === tenant && r.status === "visit_booked")!;

  renderApp("/admissions", { as: persona(tenant, "admin"), modules: MODULES });
  fireEvent.click(await screen.findByRole("button", { name: "Create application" }));
  const dialog = within(await screen.findByRole("dialog"));
  await dialog.findByRole("option", { name: new RegExp(lead.learnerName) });
  fireEvent.change(dialog.getByLabelText(/Enquiry/), { target: { value: lead.id } });
  fireEvent.change(dialog.getByLabelText(/Application number/), { target: { value: "App796" } });
  fireEvent.change(dialog.getByLabelText(/Date of birth/), { target: { value: "2020-02-02" } });
  await waitFor(() =>
    expect((dialog.getByLabelText(/Academic year/) as HTMLSelectElement).value).not.toBe(""),
  );
  fireEvent.change(dialog.getByLabelText(/Name the first application form/), {
    target: { value: "Admissions" },
  });
  fireEvent.click(dialog.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(mockDb.applications.some((r) => r.applicationNumber === "App796")).toBe(true),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const tab = screen.getByRole("tab", { name: "Applications" });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  fireEvent.click(await screen.findByRole("button", { name: "Add to waitlist" }));
  expect(await screen.findByRole("dialog", { name: "Add to waitlist" })).toBeVisible();
});

it("requires confirmation before submitting an accepted place", async () => {
  const tenant = TENANT.littleSteps;
  const offer = mockDb.admissionOffers.find((o) => o.tenantId === tenant)!;
  offer.status = "accepted";
  offer.respondedAt = new Date().toISOString();
  mockDb.applications.find((a) => a.id === offer.applicationId)!.status = "accepted";
  renderApp("/admissions", { as: persona(tenant, "admin"), modules: MODULES });
  const tab = await screen.findByRole("tab", { name: "Offers & waitlist" });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  fireEvent.click(await screen.findByRole("button", { name: "Enrol learner" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.click(dialog.getByRole("checkbox"));
  expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled();
});
