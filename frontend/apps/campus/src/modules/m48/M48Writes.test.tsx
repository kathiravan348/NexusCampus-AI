import type { PayRun, PayrollAnomalyFlag, Payslip } from "@nexus/contracts";
import { formatMoney } from "@nexus/i18n";
import { mockDb, STAGE5_PAY_IDS, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/people/payroll";
const T = { timeout: 5000 } as const;

function stripPermission(permission: string) {
  for (let i = 0; i < mockDb.roles.length; i += 1) {
    const role = mockDb.roles[i]!;
    if (role.tenantId === TENANT.riverside) {
      mockDb.roles[i] = { ...role, permissions: role.permissions.filter((p) => p !== permission) };
    }
  }
}

function addDraftRunWithFlag(options?: { withSlip?: boolean; severity?: "critical" | "warning" }) {
  const baseRun = mockDb.payRuns.find((r) => r.id === STAGE5_PAY_IDS[TENANT.riverside].paidRun)!;
  const baseSlip = mockDb.payslips.find((s) => s.payRunId === baseRun.id)!;
  const baseFlag = mockDb.payrollAnomalyFlags.find((f) => f.payRunId === baseRun.id)!;
  const runId = "run-riverside-dec-draft";
  const slipId = "slip-riverside-dec-1";
  const flagId = "flag-riverside-dec-1";

  const draftRun: PayRun = {
    ...baseRun,
    id: runId,
    periodStart: "2026-12-01",
    periodEnd: "2026-12-31",
    payDate: "2026-12-31",
    status: "draft",
    staffCount: 0,
    grossTotal: 0,
    deductionTotal: 0,
    netTotal: 0,
    approvedByStaffProfileId: null,
    approvedAt: null,
  };
  mockDb.payRuns.push(draftRun);

  if (options?.withSlip !== false) {
    const slip: Payslip = {
      ...baseSlip,
      id: slipId,
      payRunId: runId,
      publishedAt: null,
    };
    mockDb.payslips.push(slip);
  }

  if (options?.severity) {
    const flag: PayrollAnomalyFlag = {
      ...baseFlag,
      id: flagId,
      payRunId: runId,
      payslipId: options.withSlip === false ? null : slipId,
      severity: options.severity,
      resolution: "open",
      resolvedByStaffProfileId: null,
      resolvedAt: null,
      resolutionNote: null,
    };
    mockDb.payrollAnomalyFlags.push(flag);
  }
  return { runId, slipId, flagId, baseSlip };
}

async function openFirstRun() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Pay runs" }));
  const runsList = await screen.findByRole("list", { name: "Pay runs" });
  const firstRun = within(runsList).getAllByRole("listitem")[0]!;
  fireEvent.click(within(firstRun).getByRole("button", { name: "View pay run" }));
  await screen.findByRole("heading", { name: "AI anomaly flags" });
}

describe("M48 writes (pay runs, AI flags and payslip file links)", () => {
  it("runs a draft pay run through calculate, critical flag dismiss, approve, publish and mark paid", async () => {
    const { baseSlip } = addDraftRunWithFlag({ severity: "critical" });
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      const { router } = renderApp(route, {
        as: persona(TENANT.riverside, "admin"),
        modules: MODULES,
      });
      await openFirstRun();

      // Draft state: Calculate and Cancel only
      expect(screen.getByRole("button", { name: "Calculate" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Mark paid" })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
      const statusRegion = await screen.findByText("Pay run calculated");
      expect(statusRegion).toHaveAttribute("role", "status");
      expect(statusRegion.textContent).not.toMatch(/£|2026|Tom|Sarah|\d/);
      const expectedNet = formatMoney(baseSlip.net, baseSlip.currency, "en-GB");
      await waitFor(() => expect(screen.getByText(expectedNet)).toBeInTheDocument(), T);
      expect(await screen.findByRole("button", { name: "Recalculate" })).toBeInTheDocument();

      // Approve blocked by open critical AI flag -> 409 message
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      expect(
        await screen.findByText("Resolve critical AI flags before approving"),
      ).toBeInTheDocument();

      // Dismiss flag: AI label stays visible, empty note -> field error (no request), Cancel returns focus
      const flagsList = screen.getByRole("list", { name: "AI anomaly flags" });
      expect(within(flagsList).getByText("AI suggestion — a person decides")).toBeInTheDocument();
      const dismissTrigger = within(flagsList).getByRole("button", { name: "Dismiss" });
      fireEvent.click(dismissTrigger);
      const dialog = await screen.findByRole("dialog", { name: "Dismiss AI anomaly flag" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Dismiss flag" }));
      expect(
        await within(dialog).findByText("Enter a note before dismissing."),
      ).toBeInTheDocument();
      expect(
        mockDb.payrollAnomalyFlags.find((f) => f.id === "flag-riverside-dec-1")?.resolution,
      ).toBe("open");

      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(dismissTrigger).toHaveFocus(), T);

      fireEvent.click(dismissTrigger);
      const reopen = await screen.findByRole("dialog", { name: "Dismiss AI anomaly flag" });
      fireEvent.change(within(reopen).getByLabelText(/Review note/), {
        target: { value: "Checked with payroll lead." },
      });
      fireEvent.click(within(reopen).getByRole("button", { name: "Dismiss flag" }));
      expect(await screen.findByText("AI anomaly flag dismissed")).toBeInTheDocument();
      await waitFor(() => expect(within(flagsList).getByText("Dismissed")).toBeInTheDocument(), T);
      expect(within(flagsList).getByText("AI suggestion — a person decides")).toBeInTheDocument();
      expect(
        within(flagsList).queryByRole("button", { name: "Confirm issue" }),
      ).not.toBeInTheDocument();

      // Approve -> Publish payslips -> Mark paid (confirm modal)
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      const approvedStatus = await screen.findByText("Pay run approved");
      expect(approvedStatus).toHaveAttribute("role", "status");
      expect(approvedStatus.textContent).not.toMatch(/£|2026|Sarah|Checked|\d/);
      expect(await screen.findByRole("button", { name: "Publish payslips" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Publish payslips" }));
      expect(await screen.findByText("Payslips published")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Mark paid" }));
      const payDialog = await screen.findByRole("dialog", { name: "Mark pay run paid" });
      fireEvent.click(within(payDialog).getByRole("button", { name: "Mark paid" }));
      expect(await screen.findByText("Pay run marked paid")).toBeInTheDocument();

      await waitFor(
        () => expect(screen.queryByRole("button", { name: "Mark paid" })).not.toBeInTheDocument(),
        T,
      );
      expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Publish payslips" })).not.toBeInTheDocument();

      // V-7 / V-2: no secrets in URL, title, or logs
      expect(router.state.location.search).toBe("");
      expect(document.title).not.toMatch(/£|Checked|2026/);
      for (const spy of spies) {
        const calls = JSON.stringify(spy.mock.calls);
        expect(calls).not.toMatch(/Checked with payroll lead|storage\.invalid/);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("lets a teacher open their own payslip PDF link once and hides run and flag controls", async () => {
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    try {
      const { router } = renderApp(route, {
        as: persona(TENANT.riverside, "teacher"),
        modules: MODULES,
      });
      expect(screen.queryByRole("tab", { name: "Pay runs" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Calculate" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Confirm issue" })).not.toBeInTheDocument();

      const list = await screen.findByRole("list", { name: "My payslips" });
      fireEvent.click(within(list).getByRole("button", { name: "View details" }));
      const openBtn = await screen.findByRole("button", { name: "Open payslip PDF" });
      fireEvent.click(openBtn);

      await waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1), T);
      expect(openSpy).toHaveBeenCalledWith(
        expect.stringMatching(/^https:\/\/storage\.invalid\/files\//),
        "_blank",
        "noopener",
      );
      expect(document.body.textContent).not.toContain("storage.invalid");
      expect(router.state.location.search).toBe("");
    } finally {
      openSpy.mockRestore();
    }
  });

  it("hides run and flag controls without m48.payroll.run and hides Open payslip PDF when file is null", async () => {
    addDraftRunWithFlag({ severity: "warning" });
    stripPermission("m48.payroll.run");

    const adminView = renderApp(route, {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
    });
    await openFirstRun();
    expect(screen.queryByRole("button", { name: "Calculate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confirm issue" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();
    adminView.unmount();

    for (let i = 0; i < mockDb.payslips.length; i += 1) {
      const slip = mockDb.payslips[i]!;
      if (slip.tenantId === TENANT.riverside) mockDb.payslips[i] = { ...slip, file: null };
    }
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    const list = await screen.findByRole("list", { name: "My payslips" });
    fireEvent.click(within(list).getByRole("button", { name: "View details" }));
    expect(await screen.findByRole("heading", { name: "Payslip details" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open payslip PDF" })).not.toBeInTheDocument();
  });

  it("maps 409 conflicts, supports confirm issue and cancel, and handles offline drop and paid unpublished publish", async () => {
    addDraftRunWithFlag({ withSlip: false, severity: "warning" });
    const admin = persona(TENANT.riverside, "admin");
    const firstView = renderApp(route, { as: admin, modules: MODULES });
    await openFirstRun();

    // Draft run with 0 slips returns 409 on calculate
    fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
    expect(
      await screen.findByText("This pay run changed. Refresh and try again"),
    ).toBeInTheDocument();

    // Confirm issue on open flag
    fireEvent.click(screen.getByRole("button", { name: "Confirm issue" }));
    expect(await screen.findByText("AI anomaly flag confirmed as an issue")).toBeInTheDocument();

    // Dropped connection when clicking Cancel confirm -> Connect to make changes
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      const cancelDialog = await screen.findByRole("dialog", { name: "Cancel pay run" });
      online.mockReturnValue(false);
      fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel pay run" }));
      expect(await within(cancelDialog).findByText("Connect to make changes")).toBeInTheDocument();

      online.mockReturnValue(true);
      act(() => window.dispatchEvent(new Event("online")));
      fireEvent.click(within(cancelDialog).getByRole("button", { name: "Cancel pay run" }));
      expect(await screen.findByText("Pay run cancelled")).toBeInTheDocument();
      await waitFor(
        () => expect(screen.queryByRole("button", { name: "Calculate" })).not.toBeInTheDocument(),
        T,
      );
    } finally {
      online.mockRestore();
    }
    firstView.unmount();

    // Paid run with an unpublished payslip shows Publish payslips until published
    const paidSlipIdx = mockDb.payslips.findIndex(
      (s) => s.payRunId === STAGE5_PAY_IDS[TENANT.riverside].paidRun,
    );
    mockDb.payslips[paidSlipIdx] = { ...mockDb.payslips[paidSlipIdx]!, publishedAt: null };
    renderApp(route, { as: admin, modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Pay runs" }));
    const runsList = await screen.findByRole("list", { name: "Pay runs" });
    const paidCard = within(runsList)
      .getAllByRole("listitem")
      .find((item) => within(item).queryByText("Paid") !== null)!;
    fireEvent.click(within(paidCard).getByRole("button", { name: "View pay run" }));
    const publishBtn = await screen.findByRole("button", { name: "Publish payslips" });
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    fireEvent.click(publishBtn);
    expect(await screen.findByText("Payslips published")).toBeInTheDocument();
    await waitFor(
      () =>
        expect(screen.queryByRole("button", { name: "Publish payslips" })).not.toBeInTheDocument(),
      T,
    );
  });
});
