import type { ServiceRequest } from "@nexus/contracts";
import { mockDb, TENANT } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/operations/service-desk";
const tenant = TENANT.riverside;
const T = { timeout: 5000 } as const;

async function draft(kind: ServiceRequest["kind"], subject: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Raise a request" }));
  const dialog = await screen.findByRole("dialog", { name: "Raise a request" });
  fireEvent.change(await within(dialog).findByLabelText("Kind"), { target: { value: kind } });
  fireEvent.change(await within(dialog).findByRole("textbox", { name: /^Subject/ }), {
    target: { value: subject },
  });
  fireEvent.change(await within(dialog).findByRole("textbox", { name: /^Details/ }), {
    target: { value: "Details of the test submission." },
  });
  return dialog;
}

async function openDetails(subject: string) {
  const heading = await screen.findByRole("heading", { name: subject }, T);
  const item = heading.closest("li")!;
  fireEvent.click(await within(item).findByRole("button", { name: "View details" }));
  return within(item);
}

async function clickEnabled(button: HTMLElement) {
  await waitFor(() => expect(button).toBeEnabled(), T);
  fireEvent.click(button);
}

function goOnline(spy: { mockReturnValue: (value: boolean) => unknown }, online: boolean) {
  spy.mockReturnValue(online);
  act(() => window.dispatchEvent(new Event(online ? "online" : "offline")));
}

describe("M63 service desk writes", () => {
  it("lets a guardian raise a complaint, post a requester comment and confirm withdrawal", async () => {
    renderApp(route, { as: persona(tenant, "guardian"), modules: MODULES });
    const subject = "Test complaint sent online";
    const dialog = await draft("complaint", subject);
    expect(within(dialog).queryByLabelText("Service")).not.toBeInTheDocument();
    fireEvent.click(await within(dialog).findByRole("button", { name: "Save" }));
    const detail = await openDetails(subject);
    fireEvent.change(await detail.findByLabelText("Comment"), {
      target: { value: "The guardian comment" },
    });
    expect(detail.queryByLabelText("Comment visibility")).not.toBeInTheDocument();
    fireEvent.click(await detail.findByRole("button", { name: "Add comment" }));
    expect(await detail.findByText("The guardian comment")).toBeInTheDocument();
    const request = mockDb.serviceRequests.find((row) => row.subject === subject)!;
    expect(
      mockDb.serviceRequestEvents.find((row) => row.serviceRequestId === request.id)?.visibility,
    ).toBe("requester");

    fireEvent.click(await detail.findByRole("button", { name: "Withdraw request" }));
    const confirm = await screen.findByRole("dialog", { name: "Withdraw request" });
    expect(request.status).toBe("open");
    fireEvent.click(await within(confirm).findByRole("button", { name: "Confirm" }));
    expect(await detail.findByText("Withdrawn", { exact: true })).toBeInTheDocument();
    expect(detail.queryByLabelText("Comment")).not.toBeInTheDocument();
  });

  it("queues a double-tapped complaint once and sends it once after reconnecting", async () => {
    const as = persona(tenant, "guardian");
    const db = freshDb();
    const scope = { tenantId: tenant, userId: as.userId };
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetch = vi.spyOn(globalThis, "fetch");
    const postCalls = () =>
      fetch.mock.calls.filter(([input, init]) => {
        const url = input instanceof Request ? input.url : String(input);
        const method = init?.method ?? (input instanceof Request ? input.method : undefined);
        return url.endsWith("/service-requests") && method === "POST";
      });
    try {
      renderApp(route, { as, modules: MODULES, db });
      const subject = "Test complaint sent on reconnect";
      const dialog = await draft("complaint", subject);
      goOnline(online, false);
      const save = await within(dialog).findByRole("button", { name: "Save" });
      fireEvent.click(save);
      fireEvent.click(save);
      expect(
        await screen.findByText("Queued — sends when you are back online"),
      ).toBeInTheDocument();
      const entries = await listOutbox(db, scope);
      expect(entries.filter((row) => row.operation === "serviceRequest.raise")).toHaveLength(1);
      expect(postCalls()).toHaveLength(0);
      goOnline(online, true);
      expect(await screen.findByRole("heading", { name: subject }, T)).toBeInTheDocument();
      expect(postCalls()).toHaveLength(1);
      expect(mockDb.serviceRequests.filter((row) => row.subject === subject)).toHaveLength(1);
    } finally {
      fetch.mockRestore();
      goOnline(online, true);
      online.mockRestore();
    }
  });

  it("blocks an offline grievance and clears it when the dialog closes", async () => {
    const as = persona(tenant, "guardian");
    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as, modules: MODULES, db });
      const dialog = await draft("grievance", "Private offline grievance");
      goOnline(online, false);
      expect(await within(dialog).findByText("Connect to save")).toBeInTheDocument();
      const save = await within(dialog).findByRole("button", { name: "Save" });
      expect(save).toBeDisabled();
      fireEvent.click(save);
      fireEvent.click(await within(dialog).findByRole("button", { name: "Cancel" }));
      expect(await listOutbox(db, { tenantId: tenant, userId: as.userId })).toHaveLength(0);
      fireEvent.click(await screen.findByRole("button", { name: "Raise a request" }));
      expect(await screen.findByRole("textbox", { name: /^Subject/ })).toHaveValue("");
      expect(await screen.findByRole("textbox", { name: /^Details/ })).toHaveValue("");
      expect(screen.queryByLabelText("Raise anonymously")).not.toBeInTheDocument();
    } finally {
      goOnline(online, true);
      online.mockRestore();
    }
  });

  it("saves an anonymous grievance without a raiser and only shows it to managers", async () => {
    const as = persona(tenant, "guardian");
    const requester = renderApp(route, { as, modules: MODULES });
    const subject = "Anonymous test grievance";
    const dialog = await draft("grievance", subject);
    fireEvent.click(await within(dialog).findByLabelText("Raise anonymously"));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Save" }));
    expect(await screen.findByText("Request submitted")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: subject })).not.toBeInTheDocument();
    expect(mockDb.serviceRequests.find((row) => row.subject === subject)).toMatchObject({
      anonymous: true,
      raisedByPersonId: null,
    });
    requester.unmount();

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "All requests" }));
    const detail = await openDetails(subject);
    expect(await detail.findByText("Anonymous")).toBeInTheDocument();
    expect(await detail.findByText("Details of the test submission.")).toBeInTheDocument();
    expect(detail.queryByText("AI suggestion — a person decides")).not.toBeInTheDocument();
  });

  it("lets managers assign, change status and comment, and shows a stale status conflict", async () => {
    const sample = mockDb.serviceRequests.find(
      (row) => row.tenantId === tenant && row.kind !== "grievance",
    )!;
    const request = {
      ...sample,
      id: "service-test-manager-actions",
      reference: "SR-9999",
      subject: "Service desk management test request",
      assignedToStaffProfileId: null,
      status: "open",
      resolvedAt: null,
    } satisfies ServiceRequest;
    const index = mockDb.serviceRequests.length;
    mockDb.serviceRequests.push(request);
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "All requests" }));
    const detail = await openDetails(request.subject);
    const staff = await detail.findByLabelText<HTMLSelectElement>("Staff member");
    const staffId = staff.options[1]!.value;
    fireEvent.change(staff, { target: { value: staffId } });
    fireEvent.click(await detail.findByRole("button", { name: "Assign" }));
    await waitFor(
      () => expect(mockDb.serviceRequests[index]?.assignedToStaffProfileId).toBe(staffId),
      T,
    );
    expect(await detail.findAllByText("Assignment", { exact: true })).not.toHaveLength(0);

    fireEvent.change(await detail.findByLabelText("New status"), { target: { value: "waiting" } });
    fireEvent.change(await detail.findByLabelText("Note (optional)"), {
      target: { value: "Waiting for a reply" },
    });
    await clickEnabled(await detail.findByRole("button", { name: "Change status" }));
    expect(await detail.findByText("Waiting for a reply")).toBeInTheDocument();
    const waiting = mockDb.serviceRequests[index]!;
    expect(waiting.status).toBe("waiting");

    const comment = await detail.findByLabelText("Comment");
    fireEvent.change(comment, {
      target: { value: "Managers only test comment" },
    });
    fireEvent.change(await detail.findByLabelText("Comment visibility"), {
      target: { value: "internal" },
    });
    await clickEnabled(await detail.findByRole("button", { name: "Add comment" }));
    expect(await detail.findByText("Managers only test comment")).toBeInTheDocument();
    expect(
      mockDb.serviceRequestEvents.find((row) => row.text === "Managers only test comment")
        ?.visibility,
    ).toBe("internal");
    await waitFor(() => expect(comment).toHaveValue(""), T);

    fireEvent.change(await detail.findByLabelText("New status"), { target: { value: "resolved" } });
    const changeStatus = await detail.findByRole("button", { name: "Change status" });
    await waitFor(() => expect(changeStatus).toBeEnabled(), T);
    mockDb.serviceRequests[index] = { ...waiting, status: "withdrawn" };
    fireEvent.click(changeStatus);
    expect(await detail.findByRole("alert")).toHaveTextContent(
      "This service desk record has changed. Refresh and try again.",
    );
  });

  it("requires separate confirmations to accept and edit AI suggestions", async () => {
    const request = mockDb.serviceRequests.find(
      (row) => row.tenantId === tenant && row.kind !== "grievance",
    )!;
    if (request.subject === null) throw new Error("Expected a readable request subject");
    const addDraft = (id: string, draftText: string) => {
      mockDb.serviceDeskAiSuggestions.push({
        id,
        tenantId: tenant,
        serviceRequestId: request.id,
        kind: "answer_draft",
        aiGenerated: true,
        suggestedCatalogueItemId: null,
        suggestedPriority: null,
        draftText,
        reasons: ["Suggested from the service catalogue."],
        createdAt: request.createdAt,
        decision: "pending",
        decidedAt: null,
        decidedByStaffProfileId: null,
      });
    };
    const decision = (id: string) => mockDb.serviceDeskAiSuggestions.find((row) => row.id === id);
    addDraft("service-test-accept", "Answer draft to accept");
    addDraft("service-test-edit", "Answer draft to edit");
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "All requests" }));
    const detail = await openDetails(request.subject);

    const first = within((await detail.findByText("Answer draft to accept")).closest("li")!);
    expect(await first.findByText("AI suggestion — a person decides")).toBeInTheDocument();
    fireEvent.click(await first.findByRole("button", { name: "Accept" }));
    const accept = await screen.findByRole("dialog", { name: "Accept" });
    expect(decision("service-test-accept")?.decision).toBe("pending");
    fireEvent.click(await within(accept).findByRole("button", { name: "Confirm" }));
    expect(await first.findByText("Accepted")).toBeInTheDocument();

    const second = within((await detail.findByText("Answer draft to edit")).closest("li")!);
    await clickEnabled(await second.findByRole("button", { name: "Edit" }));
    const edit = await screen.findByRole("dialog", { name: "Edit" });
    fireEvent.change(await within(edit).findByLabelText("Edited text"), {
      target: { value: "Human-edited answer" },
    });
    expect(decision("service-test-edit")?.draftText).toBe("Answer draft to edit");
    fireEvent.click(await within(edit).findByRole("button", { name: "Confirm" }));
    expect(await second.findByText("Human-edited answer")).toBeInTheDocument();
    await waitFor(() => expect(decision("service-test-edit")?.decision).toBe("edited"), T);
  });
});
