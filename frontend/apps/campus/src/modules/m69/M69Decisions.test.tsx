import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/international";
const T = { timeout: 5000 } as const;

afterEach(() => {
  resetMockDb();
});

describe("M69 decisions and permissions (credit transfers & AI checklists)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M69")?.load();
  }, 20_000);

  it("approves and rejects requested credit transfers (empty reason -> field error), accepts and dismisses pending AI checklists without changing items", async () => {
    const requestedTransfer = mockDb.creditTransfers.find(
      (t) => t.tenantId === TENANT.northbridge && t.status === "requested",
    )!;
    // Add a second requested transfer so both Approve and Reject are exercised end-to-end.
    mockDb.creditTransfers.push({
      ...requestedTransfer,
      id: "crtr-nb-test-reject",
      externalInstitution: "Alpine Technical Institute",
      externalCourse: "Quantum Optics",
      externalCredits: 4,
    });
    const pendingChecklist = mockDb.mobilityChecklists.find(
      (c) => c.tenantId === TENANT.northbridge && c.decision === "pending",
    )!;
    const originalItems = pendingChecklist.items.map((item) => ({ ...item }));
    mockDb.mobilityChecklists.push({
      ...pendingChecklist,
      id: "mbch-nb-test-dismiss",
      destinationCountry: "JP",
      items: [
        { document: "Certificate of eligibility", why: "Required for Japanese student visa." },
      ],
    });

    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    await screen.findByRole("heading", { name: "International & mobility", level: 1 }, T);

    // 1. Credit transfers tab: approve first requested transfer, reject second (empty reason -> field error).
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Credit transfers" }));
    const transferList = await screen.findByRole("list", { name: "Credit transfers" }, T);

    // Already decided (rejected) transfer shows no Approve / Reject button.
    const decidedCard = (await within(transferList).findByText("Materials science", {}, T)).closest(
      "li",
    )!;
    expect(within(decidedCard).queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(within(decidedCard).queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();

    // Approve requested transfer.
    const approveCard = within(transferList)
      .getByText(requestedTransfer.externalCourse)
      .closest("li")!;
    fireEvent.click(within(approveCard).getByRole("button", { name: "Approve" }));
    const approveDialog = await screen.findByRole("dialog", { name: "Approve credit transfer" }, T);
    fireEvent.change(within(approveDialog).getByLabelText("Granted credits"), {
      target: { value: "3" },
    });
    fireEvent.click(within(approveDialog).getByRole("button", { name: "Approve transfer" }));
    const approveToast = await screen.findByText("Credit transfer approved", {}, T);
    expect(approveToast.textContent).not.toContain(requestedTransfer.externalInstitution);
    expect(approveToast.textContent).not.toContain(requestedTransfer.externalCourse);
    await waitFor(
      () =>
        expect(
          within(approveCard).queryByRole("button", { name: "Approve" }),
        ).not.toBeInTheDocument(),
      T,
    );

    // Reject second requested transfer: empty reason -> field error, nothing sent.
    const rejectCard = within(transferList).getByText("Quantum Optics").closest("li")!;
    fireEvent.click(within(rejectCard).getByRole("button", { name: "Reject" }));
    const rejectDialog = await screen.findByRole("dialog", { name: "Reject credit transfer" }, T);
    fireEvent.click(within(rejectDialog).getByRole("button", { name: "Reject transfer" }));
    expect(
      await within(rejectDialog).findByText("Enter a reason for rejecting this transfer", {}, T),
    ).toBeVisible();
    expect(mockDb.creditTransfers.find((t) => t.id === "crtr-nb-test-reject")?.status).toBe(
      "requested",
    );

    fireEvent.change(within(rejectDialog).getByLabelText("Rejection reason"), {
      target: { value: "Syllabus hours below threshold" },
    });
    fireEvent.click(within(rejectDialog).getByRole("button", { name: "Reject transfer" }));
    const rejectToast = await screen.findByText("Credit transfer rejected", {}, T);
    expect(rejectToast.textContent).not.toContain("Syllabus hours");
    expect(rejectToast.textContent).not.toContain("Quantum Optics");
    await waitFor(
      () =>
        expect(
          within(rejectCard).queryByRole("button", { name: "Reject" }),
        ).not.toBeInTheDocument(),
      T,
    );

    // 2. AI checklists tab: accept one pending checklist, dismiss the other; items unchanged.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "AI checklists" }));
    const checklistList = await screen.findByRole("list", { name: "AI checklists" }, T);

    // Already accepted checklist shows no Accept / Dismiss buttons.
    const acceptedRow = (await within(checklistList).findByText("Accepted", {}, T)).closest("li")!;
    expect(within(acceptedRow).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(within(acceptedRow).queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();

    const firstPending = within(checklistList)
      .getByText("Proof of funds")
      .closest("ul")!
      .closest("li")!;
    fireEvent.click(within(firstPending).getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("Checklist accepted", {}, T)).toBeVisible();
    await waitFor(
      () =>
        expect(
          within(firstPending).queryByRole("button", { name: "Accept" }),
        ).not.toBeInTheDocument(),
      T,
    );
    expect(mockDb.mobilityChecklists.find((c) => c.id === pendingChecklist.id)?.items).toEqual(
      originalItems,
    );

    const secondPending = within(checklistList)
      .getByText("Certificate of eligibility")
      .closest("ul")!
      .closest("li")!;
    fireEvent.click(within(secondPending).getByRole("button", { name: "Dismiss" }));
    expect(await screen.findByText("Checklist dismissed", {}, T)).toBeVisible();
    await waitFor(
      () =>
        expect(
          within(secondPending).queryByRole("button", { name: "Dismiss" }),
        ).not.toBeInTheDocument(),
      T,
    );
  }, 20_000);

  it("hides transfer decision controls when admin lacks m69.transfer.decide, and hides all write controls from teacher, learner and guardian", async () => {
    for (const role of mockDb.roles) {
      if (role.tenantId === TENANT.northbridge) {
        role.permissions = role.permissions.filter((p) => p !== "m69.transfer.decide");
      }
    }

    const rendered = renderApp(route, {
      as: persona(TENANT.northbridge, "admin"),
      modules: MODULES,
    });
    await screen.findByRole("heading", { name: "International & mobility", level: 1 }, T);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Credit transfers" }));
    const transferList = await screen.findByRole("list", { name: "Credit transfers" }, T);
    expect(await within(transferList).findByText("Applied statistics", {}, T)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    rendered.unmount();

    for (const role of ["teacher", "learner", "guardian"] as const) {
      const view = renderApp(route, { as: persona(TENANT.northbridge, role), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
      expect(
        screen.queryByRole("button", { name: /add|edit|approve|reject|accept|dismiss|nominate/i }),
      ).not.toBeInTheDocument();
      view.unmount();
    }
  }, 15_000);
});
