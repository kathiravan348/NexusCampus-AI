import { formatMoney } from "@nexus/i18n";
import { STAGE5_PAY_IDS, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/people/payroll";

describe("PayRunsTab & PayrollOutputsTab (M48)", () => {
  it("shows a Riverside admin pay runs newest first, run payslips with on-demand details, AI flags, filings and bank files", async () => {
    const { router } = renderApp(route, {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
    });

    expect(await screen.findByRole("heading", { level: 1, name: "Payroll" })).toBeInTheDocument();

    // Admin's My payslips shows only their own published payslip (not other staff)
    const ownList = await screen.findByRole("list", { name: "My payslips" });
    expect(within(ownList).getAllByRole("listitem")).toHaveLength(1);
    expect(
      within(ownList).getByText(`Net pay: ${formatMoney(302_400, "GBP", "en-GB")}`),
    ).toBeInTheDocument();
    expect(screen.queryByText(/4201/)).not.toBeInTheDocument();

    // Pay runs tab: newest first (Nov Calculated, then Oct Paid)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Pay runs" }));
    const runsList = await screen.findByRole("list", { name: "Pay runs" });
    const runItems = within(runsList).getAllByRole("listitem");
    expect(runItems).toHaveLength(2);
    expect(within(runItems[0]!).getByText("Calculated")).toBeInTheDocument();
    expect(within(runItems[1]!).getByText("Paid")).toBeInTheDocument();
    expect(within(runItems[1]!).getByText(/3 staff members/)).toBeInTheDocument();
    expect(
      within(runItems[1]!).getByText(formatMoney(896_000, "GBP", "en-GB")),
    ).toBeInTheDocument();
    expect(within(runItems[1]!).getByText(formatMoney(89_600, "GBP", "en-GB"))).toBeInTheDocument();
    expect(
      within(runItems[1]!).getByText(formatMoney(806_400, "GBP", "en-GB")),
    ).toBeInTheDocument();
    expect(within(runItems[1]!).getByText(/^Approved by .+ on /)).toBeInTheDocument();

    // Open the Paid run detail (kept in component state, never URL)
    fireEvent.click(within(runItems[1]!).getByRole("button", { name: "View pay run" }));
    const runSlips = await screen.findByRole("list", { name: "Pay run payslips" });
    const slipItems = within(runSlips).getAllByRole("listitem");
    expect(slipItems).toHaveLength(3);
    expect(within(runSlips).getByText("Staff member 2")).toBeInTheDocument();

    // Lines and bank digits hidden until one payslip is opened
    expect(screen.queryByText("Basic pay")).not.toBeInTheDocument();
    expect(screen.queryByText(/4201|4202|4203/)).not.toBeInTheDocument();

    fireEvent.click(within(slipItems[0]!).getByRole("button", { name: "View details" }));
    expect(await screen.findByRole("heading", { name: "Payslip details" })).toBeInTheDocument();
    expect(screen.getByText("Basic pay")).toBeInTheDocument();
    expect(screen.getByText("Demo withholding")).toBeInTheDocument();
    expect(screen.getByText("•••• 4201")).toBeInTheDocument();

    // AI anomaly flags for the run
    const flagsList = await screen.findByRole("list", { name: "AI anomaly flags" });
    expect(within(flagsList).getByText("AI suggestion — a person decides")).toBeInTheDocument();
    expect(within(flagsList).getByText("Missing component")).toBeInTheDocument();
    expect(within(flagsList).getByText("Warning")).toBeInTheDocument();
    expect(within(flagsList).getByText("Confirmed issue")).toBeInTheDocument();
    expect(
      within(flagsList).getByText("lines: Review the component codes in lines."),
    ).toBeInTheDocument();
    expect(within(flagsList).getByText(/^Resolved by .+ on /)).toBeInTheDocument();

    // Return to pay runs list
    fireEvent.click(screen.getByRole("button", { name: "Back to pay runs" }));
    expect(await screen.findByRole("list", { name: "Pay runs" })).toBeInTheDocument();

    // Filings & bank files tab (metadata only: no file contents, no account numbers)
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Filings & bank files" }));
    const filingsList = await screen.findByRole("list", { name: "Statutory filings" });
    expect(within(filingsList).getByText("Monthly withholding")).toBeInTheDocument();
    expect(within(filingsList).getByText("Generated")).toBeInTheDocument();
    expect(within(filingsList).getByText(/Country: GB/)).toBeInTheDocument();

    const bankList = await screen.findByRole("list", { name: "Bank payment files" });
    expect(within(bankList).getByText("CSV")).toBeInTheDocument();
    expect(within(bankList).getByText("Generated")).toBeInTheDocument();
    expect(
      within(bankList).getByText(`3 payments · ${formatMoney(806_400, "GBP", "en-GB")}`),
    ).toBeInTheDocument();
    expect(within(bankList).getByText(/^Created: /)).toBeInTheDocument();
    expect(screen.queryByText(/4201|4202|4203/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(STAGE5_PAY_IDS[TENANT.riverside].bankArtifact),
    ).not.toBeInTheDocument();

    // V-7: selected run and payslip never enter URL
    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
  });
});
