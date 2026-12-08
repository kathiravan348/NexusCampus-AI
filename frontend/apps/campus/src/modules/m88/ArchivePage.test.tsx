import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.northbridge;
const route = "/operations/archive";
const title = "Archive & statutory returns";
const T = { timeout: 5000 } as const;

describe("ArchivePage (M88)", () => {
  it("shows archive records and versions to a reader without loading return data", async () => {
    for (const [index, role] of mockDb.roles.entries()) {
      if (role.tenantId !== tenant) continue;
      mockDb.roles[index] = {
        ...role,
        permissions: [
          ...role.permissions.filter((permission) => !permission.startsWith("m88.")),
          "m88.archive.read",
        ],
      };
    }
    const version = mockDb.archiveRecordVersions.find((row) => row.tenantId === tenant)!;
    const record = mockDb.archiveRecords.find((row) => row.id === version.recordId)!;
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      const { router } = renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
      expect(screen.getByRole("note")).toHaveTextContent(
        "Demo data. Nothing on this screen is real.",
      );
      expect(screen.getByRole("tab", { name: "Archive" })).toHaveAttribute("aria-selected", "true");
      expect(screen.queryByRole("tab", { name: "Statutory returns" })).not.toBeInTheDocument();

      const list = await screen.findByRole("list", { name: "Archive records" }, T);
      const heading = within(list).getByRole("heading", { name: record.title });
      const row = within(heading.closest("li")!);
      fireEvent.click(row.getByRole("button", { name: "View details" }));
      const versions = await row.findByRole("list", { name: "Versions" }, T);
      expect(within(versions).getByText(`Version ${version.version}`)).toBeVisible();
      expect(versions).toHaveTextContent(version.mediaType);
      expect(within(versions).queryByRole("link")).not.toBeInTheDocument();
      expect(row.queryByRole("button", { name: /legal hold/i })).not.toBeInTheDocument();
      expect(router.state.location.pathname).toBe(route);
      expect(document.title).not.toContain(record.title);
      expect(
        fetch.mock.calls.some(([request]) => {
          const url = request instanceof Request ? request.url : String(request);
          return url.includes("/statutory-return-");
        }),
      ).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("shows crypto-shredded records with no write control", async () => {
    const version = mockDb.archiveRecordVersions.find((row) => row.tenantId === tenant)!;
    const record = mockDb.archiveRecords.find((row) => row.id === version.recordId)!;
    Object.assign(record, {
      retentionState: "crypto_shredded",
      legalHold: false,
      legalHoldNote: null,
    });
    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });

    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Archive" }, T));
    const heading = await screen.findByRole("heading", { name: record.title }, T);
    const row = within(heading.closest("li")!);
    expect(row.getByText("Crypto-shredded")).toBeVisible();
    fireEvent.click(row.getByRole("button", { name: "View details" }));
    expect(await row.findByRole("list", { name: "Versions" }, T)).toBeVisible();
    expect(row.queryByRole("button", { name: /legal hold/i })).not.toBeInTheDocument();
  });

  it("hides the menu entry and denies the route without M88 permissions", async () => {
    const as = persona(tenant, "teacher");
    const home = renderApp("/", { as, modules: MODULES });
    const nav = await screen.findByRole("navigation", { name: "Main navigation" }, T);
    expect(within(nav).queryByRole("link", { name: title })).not.toBeInTheDocument();
    home.unmount();
    renderApp(route, { as, modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
  });
});
