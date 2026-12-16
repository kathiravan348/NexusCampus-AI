import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/service-desk";

describe("Service desk (M63)", () => {
  it.each(["guardian", "teacher"] as const)(
    "only shows a %s their own requests and never queries AI suggestions",
    async (role) => {
      const as = persona(tenant, role);
      const requester = mockDb.users.find((row) => row.id === as.userId)!;
      const otherRequest = mockDb.serviceRequests.find(
        (row) => row.tenantId === tenant && row.raisedByPersonId !== requester.personId,
      )!;
      const otherSubject = otherRequest.subject;
      if (otherSubject === null) throw new Error("Expected a readable demo request subject");
      const ownRequest = {
        ...otherRequest,
        id: "service-desk-test-own-request",
        reference: "SR-9998",
        kind: "complaint" as const,
        catalogueItemId: null,
        namedPersonIds: [],
        raisedByPersonId: requester.personId,
        anonymous: false,
        subject: "My service desk test complaint",
      };
      mockDb.serviceRequests.push(ownRequest);
      mockDb.serviceRequestEvents.push({
        id: "service-desk-test-internal-event",
        tenantId: tenant,
        serviceRequestId: ownRequest.id,
        kind: "comment",
        visibility: "internal",
        text: "Staff-only test note",
        fromStatus: null,
        toStatus: null,
        actorPersonId: null,
        createdAt: ownRequest.createdAt,
      });
      const fetch = vi.spyOn(globalThis, "fetch");
      try {
        const { router } = renderApp(route, { as, modules: MODULES });
        expect(await screen.findByRole("heading", { name: "Service desk" })).toBeInTheDocument();
        expect(screen.getByRole("note")).toHaveTextContent(
          "Demo data. Nothing on this screen is real.",
        );
        const list = await screen.findByRole("list", { name: "My requests" });
        const item = (await within(list).findByText(ownRequest.subject)).closest("li")!;
        expect(within(list).queryByText(otherSubject)).not.toBeInTheDocument();
        fireEvent.click(await within(item).findByRole("button", { name: "View details" }));
        expect(await within(item).findByRole("heading", { name: "Activity" })).toBeInTheDocument();
        expect(await within(item).findByText("No activity yet")).toBeInTheDocument();
        expect(within(item).queryByText("Staff-only test note")).not.toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: "All requests" })).not.toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: "Manage request" })).not.toBeInTheDocument();
        expect(
          screen.queryByRole("button", { name: /Assign|Change status|Accept|Edit|Reject/ }),
        ).not.toBeInTheDocument();
        const calls = fetch.mock.calls.map(([input]) =>
          input instanceof Request ? input.url : String(input),
        );
        expect(calls.some((url) => url.includes("/service-request-events"))).toBe(true);
        expect(calls.some((url) => url.includes("/service-desk-ai-suggestions"))).toBe(false);
        expect(router.state.location.pathname).toBe(route);
        expect(router.state.location.search).toBe("");
        expect(document.title).not.toContain(ownRequest.subject);
        expect(document.title).not.toContain(ownRequest.reference);
      } finally {
        fetch.mockRestore();
      }
    },
  );

  it("denies the menu and route without ticket read permission", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId === tenant) {
        mockDb.roles[index] = {
          ...role,
          permissions: role.permissions.filter((permission) => permission !== "m63.ticket.read"),
        };
      }
    }
    const as = persona(tenant, "guardian");
    const home = renderApp("/", { as, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" });
    expect(within(nav).queryByRole("link", { name: "Service desk" })).not.toBeInTheDocument();
    home.unmount();
    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
  });
});
