import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/facilities";
const aiLabel = "AI suggestion — a person decides";

describe("TicketsTab (M59)", () => {
  it("shows teachers their own tickets without manager requests", async () => {
    const teacher = persona(tenant, "teacher");
    const person = mockDb.users.find((user) => user.id === teacher.userId)!.personId;
    const tickets = mockDb.maintenanceTickets.filter((ticket) => ticket.tenantId === tenant);
    const own = tickets.filter((ticket) => ticket.reportedByPersonId === person);
    const other = tickets.find((ticket) => ticket.reportedByPersonId !== person)!;
    const requested: string[] = [];
    const fetch = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      requested.push(url);
      return fetch(input, init);
    });

    try {
      const { router } = renderApp(route, { as: teacher, modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Maintenance" }));
      const list = await screen.findByRole("list", { name: "Maintenance tickets" });
      const cards = within(list).getAllByRole("listitem");
      expect(cards).toHaveLength(own.length);
      expect(tickets.length).toBeGreaterThan(cards.length);

      for (const [index, ticket] of own.entries()) {
        const card = within(cards[index]!);
        expect(card.queryByText(ticket.description)).not.toBeInTheDocument();
        fireEvent.click(card.getByRole("button", { name: "View details" }));
        expect(await card.findByText(ticket.description)).toBeInTheDocument();
        const count = ticket.photoFileIds.length;
        expect(card.getByText(`${count} ${count === 1 ? "photo" : "photos"}`)).toBeInTheDocument();
        for (const id of ticket.photoFileIds) {
          expect(cards[index]!.innerHTML).not.toContain(id);
        }
        expect(card.queryByRole("img")).not.toBeInTheDocument();
        expect(card.queryByRole("link")).not.toBeInTheDocument();
        expect(document.title).not.toContain(ticket.description);
        expect(document.title).not.toContain(ticket.id);
      }

      expect(screen.queryByText(other.description)).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Plans" })).not.toBeInTheDocument();
      expect(screen.queryByText(aiLabel)).not.toBeInTheDocument();
      expect(requested.some((url) => url.includes("/maintenance-tickets/"))).toBe(true);
      expect(requested.some((url) => url.includes("/maintenance-plans"))).toBe(false);
      expect(requested.some((url) => url.includes("/maintenance-ai-triages"))).toBe(false);
      expect(router.state.location.pathname).toBe(route);
      expect(router.state.location.search).toBe("");
      expect(router.state.location.hash).toBe("");
    } finally {
      spy.mockRestore();
    }
  });

  it("shows all Riverside tickets and ticket-specific AI suggestions to an admin", async () => {
    const tickets = mockDb.maintenanceTickets.filter((ticket) => ticket.tenantId === tenant);
    const triage = mockDb.maintenanceAiTriages.find((item) => item.tenantId === tenant)!;
    const ticket = tickets.find(({ id }) => id === triage.ticketId)!;

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Maintenance" }));
    const list = await screen.findByRole("list", { name: "Maintenance tickets" });
    const cards = within(list).getAllByRole("listitem");
    expect(cards).toHaveLength(tickets.length);
    expect(screen.queryByText(aiLabel)).not.toBeInTheDocument();

    expect(ticket.category).toBe("plumbing");
    const card = within(within(list).getByText("Plumbing").closest("li")!);
    fireEvent.click(card.getByRole("button", { name: "View details" }));
    expect(await card.findByText(ticket.description)).toBeInTheDocument();
    const suggestions = await card.findByRole("list", { name: "AI triage" });
    expect(within(suggestions).getByText(aiLabel)).toBeInTheDocument();
    expect(within(suggestions).getByText(/^Suggested category:/)).toBeInTheDocument();
    expect(within(suggestions).getByText(/^Suggested priority:/)).toBeInTheDocument();
    for (const reason of triage.reasons) {
      expect(within(suggestions).getByText(reason)).toBeInTheDocument();
    }
    fireEvent.click(card.getByRole("button", { name: "Hide details" }));
    expect(screen.queryByText(aiLabel)).not.toBeInTheDocument();
  });

  it("shows the AI triage empty state when a ticket has no suggestion", async () => {
    mockDb.maintenanceAiTriages.splice(0);
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Maintenance" }));
    const list = await screen.findByRole("list", { name: "Maintenance tickets" });
    fireEvent.click(within(list).getAllByRole("button", { name: "View details" })[0]!);
    expect(await screen.findByText("No AI suggestions for this ticket.")).toBeInTheDocument();
  });
});
