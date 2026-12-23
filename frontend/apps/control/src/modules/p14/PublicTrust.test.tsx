import { STAFF, controlDb, resetControlDb } from "@nexus/mocks/control";
import { CONTROL_STAFF_KEY } from "@nexus/services/control";
import { QueryClient } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ControlProviders } from "../../App";
import { CONTROL_MODULES } from "../../app/modules";
import { controlRoutes } from "../../app/router";

const T = { timeout: 5000 } as const;

function renderTrust() {
  sessionStorage.setItem(CONTROL_STAFF_KEY, STAFF.okafor);
  const router = createMemoryRouter(controlRoutes(CONTROL_MODULES), { initialEntries: ["/trust"] });
  render(
    <ControlProviders
      createClient={() => new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </ControlProviders>,
  );
}
const list = async (name: string) => within(await screen.findByRole("list", { name }, T));
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }, T));
const type = (box: ReturnType<typeof within>, label: string, value: string) =>
  fireEvent.change(box.getByLabelText(label), { target: { value } });
const publish = (box: ReturnType<typeof within>) =>
  fireEvent.click(box.getByRole("button", { name: "Publish" }));

afterEach(() => {
  resetControlDb();
});

describe("P14 Public trust centre", () => {
  it("changes the state of a part", async () => {
    renderTrust();
    const parts = await list("Service status");
    fireEvent.click(await parts.findByRole("button", { name: "Change Mobile sync" }, T));
    const box = await dialog("Mobile sync");
    expect(box.getByRole("button", { name: "Publish" })).toBeDisabled();
    type(box, "Status", "operational");
    publish(box);
    await expect.poll(() => controlDb.publicStatus.overall, T).toBe("operational");
  });

  it("reports an incident and solves it with an update", async () => {
    renderTrust();
    fireEvent.click(await screen.findByRole("button", { name: "Report an incident" }, T));
    const box = await dialog("Report an incident");
    type(box, "What is wrong", "Slow file storage");
    fireEvent.click(box.getByRole("checkbox", { name: "File storage" }));
    expect(box.getByRole("button", { name: "Publish" })).toBeDisabled();
    type(box, "Message", "Files open slowly.");
    publish(box);
    const incidents = await list("Public incidents");
    fireEvent.click(
      await incidents.findByRole("button", { name: "Add an update to Slow file storage" }, T),
    );
    const update = await dialog("Slow file storage");
    type(update, "Status", "resolved");
    type(update, "Message", "Files open normally again.");
    publish(update);
    expect(await incidents.findByText("Files open normally again.", {}, T)).toBeVisible();
    expect(
      incidents.queryByRole("button", { name: "Add an update to Slow file storage" }),
    ).not.toBeInTheDocument();
  });

  it("asks for dates before a certificate is certified, and warns when a report goes", async () => {
    renderTrust();
    const certificates = await list("Public certificates");
    fireEvent.click(await certificates.findByRole("button", { name: "Change SOC 2 Type II" }, T));
    const box = await dialog("SOC 2 Type II");
    type(box, "Status", "certified");
    expect(box.getByRole("button", { name: "Publish" })).toBeDisabled();
    type(box, "Valid from", "2026-12-01");
    type(box, "Valid until", "2027-12-01");
    publish(box);
    const soc2 = () => controlDb.publicCertificates.find((row) => row.name === "SOC 2 Type II");
    await expect.poll(() => soc2()?.status, T).toBe("certified");

    fireEvent.click(await certificates.findByRole("button", { name: "Change ISO 27001" }, T));
    const iso = await dialog("ISO 27001");
    expect(iso.queryByText(/taken off the certificate/)).not.toBeInTheDocument();
    type(iso, "Status", "expired");
    expect(iso.getByText(/taken off the certificate/)).toBeVisible();
  });
});
