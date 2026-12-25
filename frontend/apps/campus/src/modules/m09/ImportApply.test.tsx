import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { it, expect } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";
import { rejectedCsv } from "./ImportApply";

it("quotes CSV values and neutralises spreadsheet formulas", () => {
  expect(rejectedCsv([{ name: "=1+1", note: 'a,"b"', phone: "+919812340002" }])).toBe(
    '"name","note","phone"\r\n"\'=1+1","a,""b""","+919812340002"',
  );
});

it("checks references without writing and then saves only new records", async () => {
  const tenant = TENANT.riverside;
  const job = mockDb.importJobs.find((j) => j.tenantId === tenant)!;
  Object.assign(job, {
    fileName: "import.csv",
    sourceFormat: "csv",
    entity: "learner",
    status: "uploaded",
    rollbackUntil: null,
  });
  renderApp("/import?job=" + job.id, { as: persona(tenant, "admin"), modules: MODULES });
  const file = new File(
    [
      "learnerNumber,legalName,dateOfBirth,admissionDate,classCode\nX799,Example Child,2014-05-06,2025-01-01,\nX798,Missing Class,2014-06-06,2025-01-01,NOCLASS",
    ],
    job.fileName,
  );
  const choose = async () =>
    fireEvent.change(await screen.findByLabelText(/Spreadsheet file/), {
      target: { files: [file] },
    });
  const click = async (name: string) =>
    fireEvent.click(await screen.findByRole("button", { name }));
  await choose();
  await click("Match columns");
  await click("Check rows");
  await screen.findByRole("button", { name: "Check linked records" });
  await choose();
  await click("Check linked records");
  await screen.findByRole("button", { name: "Download rejected rows (CSV)" });
  expect(mockDb.learners.some((r) => r.learnerNumber === "X799")).toBe(false);
  await click("Save new records");
  await waitFor(() => expect(job.status).toBe("completed"));
  expect(mockDb.learners.filter((r) => r.learnerNumber === "X799")).toHaveLength(1);
  expect(mockDb.learners.some((r) => r.learnerNumber === "X798")).toBe(false);
});
