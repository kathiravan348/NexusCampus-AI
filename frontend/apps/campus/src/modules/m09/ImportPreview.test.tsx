import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { it, expect } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

it("checks an uploaded CSV without copying cell values into issues", async () => {
  const tenant = TENANT.riverside;
  const job = mockDb.importJobs.find((j) => j.tenantId === tenant)!;
  Object.assign(job, {
    fileName: "test.csv",
    sourceFormat: "csv",
    entity: "learner",
    status: "uploaded",
    rollbackUntil: null,
  });
  renderApp("/import?job=" + job.id, { as: persona(tenant, "admin"), modules: MODULES });
  const input = await screen.findByLabelText(/Spreadsheet file/);
  const file = new File(
    [
      "Learner number,Legal name,Date of birth,Admission date\n1,Private,2011-01-01,2026-01-01\n2,Secret,invalid,2026-01-01",
    ],
    job.fileName,
  );
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: "Match columns" }));
  const run = await screen.findByRole("button", { name: "Check rows" });
  expect(run).toBeEnabled();
  fireEvent.click(run);
  await waitFor(() => expect(job.status).toBe("dry_run_ready"));
  expect(job.errorRows).toBe(1);
  expect(JSON.stringify(mockDb.importRowIssues[job.id])).not.toContain("Secret");
});
