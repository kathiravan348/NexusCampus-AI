import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const requests = () => mockDb.leaveRequests.filter((row) => row.tenantId === TENANT.riverside);
const press = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));

describe("Learner leave", () => {
  it("lets staff read and decide the waiting requests", async () => {
    const row = requests().find((item) => item.status === "pending")!;
    renderApp("/attendance", { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await screen.findByRole("heading", { name: "Learner leave" });
    expect(screen.queryByText(row.reason, { exact: false })).not.toBeInTheDocument();
    await press("Show leave requests");
    expect(await screen.findByText(`Reason: ${row.reason}`)).toBeVisible();
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]!);
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Approve" }));
    expect(await screen.findByText("The decision was saved.")).toBeVisible();
    expect(requests().some((item) => item.id === row.id && item.status === "approved")).toBe(true);
  });

  it("lets a family ask for one day and withdraw it", async () => {
    mockDb.leaveRequests.length = 0;
    renderApp("/family", { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
    await press("Ask for leave");
    const dialog = within(await screen.findByRole("dialog"));
    const send = dialog.getByRole("button", { name: "Send request" });
    expect(send).toBeDisabled();
    const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    fireEvent.change(dialog.getByLabelText(/First day/), { target: { value: day } });
    fireEvent.change(dialog.getByLabelText(/Reason/), { target: { value: "A family day" } });
    fireEvent.click(send);
    expect(await screen.findByText("Your request was sent.")).toBeVisible();
    expect(requests()).toMatchObject([{ from: day, to: day, status: "pending" }]);
    await press("Show leave requests");
    await press("Withdraw");
    const confirm = within(await screen.findByRole("dialog"));
    fireEvent.click(confirm.getByRole("button", { name: "Withdraw" }));
    await waitFor(() => expect(requests()[0]?.status).toBe("cancelled"));
  });
});
