import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CredentialList } from "./CredentialList";

function renderList(
  tenant: string,
  role: string,
  props: { issuer: boolean; showLearner: boolean; canRevoke?: boolean; canShare?: boolean },
) {
  signInAs(persona(tenant, role));
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CredentialList {...props} />
    </AppProviders>,
  );
}

describe("CredentialList", () => {
  it("shows a Riverside guardian their linked children's credentials, never hashes, proofs or write controls", async () => {
    renderList(TENANT.riverside, "guardian", { issuer: false, showLearner: true });
    expect(
      await screen.findByRole("heading", { name: "Your children's credentials" }),
    ).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Issued credentials" });
    const rows = within(list).getAllByRole("listitem");
    const riverside = mockDb.issuedCredentials.filter((row) => row.tenantId === TENANT.riverside);
    expect(rows).toHaveLength(riverside.length);
    expect(within(list).getAllByText(/^Verification code [A-Z0-9]+$/)).toHaveLength(rows.length);
    expect(within(list).queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument();
    expect(
      within(list).queryByRole("button", { name: "Hide from family" }),
    ).not.toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: "Show to family" })).not.toBeInTheDocument();
    for (const row of riverside) {
      expect(screen.queryByText(row.recipientIdentityHash, { exact: false })).toBeNull();
      if (row.proof)
        expect(screen.queryByText(row.proof.verificationMethod, { exact: false })).toBeNull();
    }
  });

  it("shows a Northbridge learner the Revoked status and ShareToggle, never the revocation reason", async () => {
    renderList(TENANT.northbridge, "learner", { issuer: false, showLearner: false });
    const list = await screen.findByRole("list", { name: "Issued credentials" });
    expect(within(list).getByText("Revoked")).toBeInTheDocument();
    expect(
      within(list).queryByText(/Issued in error prior to final lab verification/),
    ).not.toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument();
    expect(
      await within(list).findByRole("button", { name: "Hide from family" }),
    ).toBeInTheDocument();
  });

  it("shows a Northbridge issuer the revocation reason and Revoke only on issued rows", async () => {
    renderList(TENANT.northbridge, "admin", {
      issuer: true,
      showLearner: true,
      canRevoke: true,
      canShare: false,
    });
    const list = await screen.findByRole("list", { name: "Issued credentials" });
    expect(
      within(list).getByText(/^Revoked on .+: Issued in error prior to final lab verification\.$/),
    ).toBeInTheDocument();
    const issuedRow = within(list).getByText("Valid").closest("li")!;
    const revokedRow = within(list).getByText("Revoked").closest("li")!;
    expect(within(issuedRow).getByRole("button", { name: "Revoke" })).toBeInTheDocument();
    expect(within(revokedRow).queryByRole("button", { name: "Revoke" })).not.toBeInTheDocument();
    expect(
      within(list).queryByRole("button", { name: "Hide from family" }),
    ).not.toBeInTheDocument();
  });
});
