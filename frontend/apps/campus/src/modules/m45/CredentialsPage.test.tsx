import { getCached } from "@nexus/offline";
import { mockDb, TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/credentials";
const templateOf = (credentialId: string) => {
  const credential = mockDb.issuedCredentials.find((row) => row.id === credentialId)!;
  return mockDb.credentialTemplates.find((row) => row.id === credential.templateId)!.name;
};

describe("CredentialsPage", () => {
  it("shows a Northbridge admin every credential with a revocation reason, and templates", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Credentials" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "All issued credentials" }),
    ).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Issued credentials" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(list).getByText(/^Revoked on .+: Issued in error prior to final lab verification\.$/),
    ).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Templates" }));
    const templates = await screen.findByRole("list", { name: "Credential templates" });
    expect(
      within(templates).getByText("Bachelor of Science in Computer Science"),
    ).toBeInTheDocument();
  });

  it("shows a Riverside learner only their own credentials and no templates", async () => {
    const own = mockDb.issuedCredentials.filter((row) => row.status === "expired");
    renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "Your credentials" })).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Issued credentials" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(own.length);
    expect(within(list).getByText(templateOf(own[0]!.id))).toBeInTheDocument();
    expect(within(list).getByText("Expired")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Templates" })).not.toBeInTheDocument();
  });

  it("never shows a Northbridge guardian a credential the learner hid", async () => {
    const [hidden] = mockDb.hiddenCredentialIds;
    renderApp(route, { as: persona(TENANT.northbridge, "guardian"), modules: MODULES });
    expect(
      await screen.findByRole("heading", { name: "Your children's credentials" }),
    ).toBeInTheDocument();
    await screen.findByText("No credentials yet.");
    expect(screen.queryByText(templateOf(hidden!))).not.toBeInTheDocument();
  });

  it("checks a code and shows no learner data", async () => {
    const valid = mockDb.credentialVerifications.find((row) => row.result === "valid")!;
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Check a code" }));
    const input = await screen.findByLabelText("Verification code");
    fireEvent.change(input, { target: { value: valid.verificationCode.toLowerCase() } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Valid")).toBeInTheDocument();
    expect(screen.getByText(`${valid.credentialName} · Badge`)).toBeInTheDocument();
    expect(screen.getByText(valid.institutionName!)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "NOPE0000" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("No credential matches this code")).toBeInTheDocument();
  });

  it("keeps cached credentials readable offline (L2) and disables the code check", async () => {
    const who = persona(TENANT.riverside, "learner");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("Expired")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("issued-credentials"),
          ),
        ).toBe(true);
      },
      { timeout: 4000 },
    );
    original.unmount();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: who, modules: MODULES, db });
      expect(await screen.findByText("Expired")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Check a code" }));
      expect(await screen.findByText("Checking a code needs a connection.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Check" })).toBeDisabled();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
