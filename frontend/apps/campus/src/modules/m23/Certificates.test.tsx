import { LEARNER, TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const papers: string[] = [];
const office = () => {
  papers.length = 0;
  vi.stubGlobal("print", () => {
    papers.push(document.querySelector("[data-print-only]")?.textContent ?? "");
    window.dispatchEvent(new Event("afterprint"));
  });
  return { as: persona(TENANT.littleSteps, "admin"), modules: MODULES };
};
afterEach(() => vi.unstubAllGlobals());

it("issues a certificate, opens it and prints it", async () => {
  renderApp("/documents", office());
  fireEvent.click(await screen.findByRole("button", { name: "Issue certificate" }));
  const dialog = within(await screen.findByRole("dialog"));
  const issue = dialog.getByRole("button", { name: "Issue" });
  fireEvent.click(issue);
  expect((await dialog.findAllByText("This field is required")).length).toBeGreaterThan(0);
  await dialog.findByRole("option", { name: /Kavya/ });
  fireEvent.change(dialog.getByLabelText(/^Learner/), { target: { value: LEARNER.lsKavya } });
  await waitFor(() => expect(dialog.getByLabelText(/^Academic year/)).not.toHaveValue(""));

  // A transfer certificate is only for a learner who has left.
  fireEvent.change(dialog.getByLabelText("Document kind"), { target: { value: "transfer" } });
  fireEvent.change(dialog.getByLabelText(/^Conduct/), { target: { value: "Kind" } });
  fireEvent.change(dialog.getByLabelText(/^Reason/), { target: { value: "Moves" } });
  fireEvent.click(issue);
  expect(await dialog.findByText(/has not left yet/)).toBeVisible();
  fireEvent.change(dialog.getByLabelText("Document kind"), { target: { value: "study" } });
  fireEvent.click(issue);

  fireEvent.click(await screen.findByRole("button", { name: "Print or save as PDF" }));
  expect(await screen.findByText("The document is ready.")).toBeVisible();
  expect(papers[0]).toContain("has been a learner of Little Steps since");
  expect(papers[0]).toContain(mockDb.issuedDocuments[0]!.number);
  expect(document.querySelector("[data-print-only]")).toBeNull();
});

it("prints the ID cards of a class", async () => {
  renderApp("/documents", office());
  fireEvent.click(await screen.findByRole("button", { name: "Print ID cards" }));
  const dialog = within(await screen.findByRole("dialog"));
  await waitFor(() => expect(dialog.getByLabelText("A class group")).not.toHaveValue(""));
  fireEvent.click(dialog.getByRole("button", { name: "Print or save as PDF" }));
  expect(await dialog.findByText("The document is ready.")).toBeVisible();
  expect(papers[0]).toMatch(/Rohan Rao.*Valid until/);
});
