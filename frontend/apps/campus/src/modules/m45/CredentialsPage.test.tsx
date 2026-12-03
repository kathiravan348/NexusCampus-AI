import { getCached } from "@nexus/offline";
import { CREDENTIAL_TEMPLATE, ISSUED_CREDENTIAL, LEARNER, mockDb, TENANT } from "@nexus/mocks";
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

/** Riverside's plan has no M91; tests that pick M91 portfolio evidence switch it on. */
function enableRiversideM91() {
  mockDb.entitlements.push({
    tenantId: TENANT.riverside,
    moduleId: "M91",
    enabled: true,
    source: "plan",
    expiresAt: null,
  });
}

describe("CredentialsPage", () => {
  it("shows a Northbridge admin every credential with a revocation reason, and templates", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Credentials" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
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

  it("shows a Riverside learner only their own credentials and lets them hide then show", async () => {
    const own = mockDb.issuedCredentials.filter((row) => row.status === "expired");
    renderApp(route, { as: persona(TENANT.riverside, "learner"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "Your credentials" })).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Demo data. Nothing on this screen is real.",
    );
    const list = await screen.findByRole("list", { name: "Issued credentials" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(own.length);
    expect(within(list).getByText(templateOf(own[0]!.id))).toBeInTheDocument();
    expect(within(list).getByText("Expired")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Templates" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Issue credential" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument();

    const hide = await within(list).findByRole("button", { name: "Hide from family" });
    await waitFor(() => expect(hide).toBeEnabled());
    fireEvent.click(hide);
    const show = await within(list).findByRole("button", { name: "Show to family" });
    expect(show).toHaveAttribute("aria-pressed", "true");
    expect(mockDb.hiddenCredentialIds).toContain(ISSUED_CREDENTIAL.rvOliverExpired);
    fireEvent.click(show);
    expect(await within(list).findByRole("button", { name: "Hide from family" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(mockDb.hiddenCredentialIds).not.toContain(ISSUED_CREDENTIAL.rvOliverExpired);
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

  it("lets a Riverside admin issue with two evidence entries, see it listed, and revoke it", async () => {
    enableRiversideM91();
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.click(await screen.findByRole("button", { name: "Issue credential" }));

    const issueDialog = await screen.findByRole("dialog");
    fireEvent.change(await within(issueDialog).findByLabelText(/Template/), {
      target: { value: CREDENTIAL_TEMPLATE.rvFracBadge },
    });
    fireEvent.change(within(issueDialog).getByLabelText(/Learner/), {
      target: { value: LEARNER.rvMia },
    });
    const boxes = await within(issueDialog).findAllByRole("checkbox");
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[1]!);
    fireEvent.click(within(issueDialog).getByRole("button", { name: "Issue credential" }));

    expect(await within(issueDialog).findByText("Credential issued.")).toBeInTheDocument();
    const codeText = within(issueDialog).getByText(/^Verification code [A-Z0-9]+$/).textContent!;
    fireEvent.click(within(issueDialog).getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const list = await screen.findByRole("list", { name: "Issued credentials" });
    const createdRow = (await within(list).findByText(codeText)).closest("li")!;
    fireEvent.click(within(createdRow).getByRole("button", { name: "Revoke" }));

    const revokeDialog = await screen.findByRole("dialog");
    fireEvent.click(within(revokeDialog).getByRole("button", { name: "Revoke credential" }));
    expect(
      await within(revokeDialog).findByText("Enter a reason to revoke this credential."),
    ).toBeInTheDocument();
    fireEvent.change(within(revokeDialog).getByLabelText(/Revocation reason/), {
      target: { value: "Issued in error" },
    });
    fireEvent.click(within(revokeDialog).getByRole("button", { name: "Revoke credential" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const refreshedRow = (await within(list).findByText(codeText)).closest("li")!;
    expect(await within(refreshedRow).findByText("Revoked")).toBeInTheDocument();
    expect(within(refreshedRow).getByText(/^Revoked on .+: Issued in error$/)).toBeInTheDocument();
  });

  it("hides Issue credential and Revoke when an issuer lacks an active staff profile", async () => {
    const admin = persona(TENANT.riverside, "admin");
    const user = mockDb.users.find((row) => row.id === admin.userId)!;
    for (let i = 0; i < mockDb.roleProfiles.length; i += 1) {
      const profile = mockDb.roleProfiles[i]!;
      if (profile.personId === user.personId && profile.kind === "staff") {
        mockDb.roleProfiles[i] = { ...profile, status: "inactive" };
      }
    }
    renderApp(route, { as: admin, modules: MODULES });
    await screen.findByRole("list", { name: "Issued credentials" });
    expect(screen.queryByRole("button", { name: "Issue credential" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument();
  });

  it.each(["guardian", "teacher"] as const)(
    "shows a Riverside %s no issue, revoke or share controls",
    async (role) => {
      renderApp(route, { as: persona(TENANT.riverside, role), modules: MODULES });
      await screen.findByRole("heading", { level: 1, name: "Credentials" });
      await screen.findByRole("heading", { level: 2, name: /credentials/i });
      expect(screen.queryByRole("button", { name: "Issue credential" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Hide from family" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Show to family" })).not.toBeInTheDocument();
    },
  );

  it("keeps cached credentials readable offline (L2) and disables writes and code check", async () => {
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
      expect(screen.getByText("Connect to save")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Hide from family" })).toBeDisabled();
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
