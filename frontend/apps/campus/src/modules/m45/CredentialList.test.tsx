import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CredentialList } from "./CredentialList";

describe("CredentialList", () => {
  it("shows a Riverside guardian their linked children's credentials, never hashes or proofs", async () => {
    signInAs(persona(TENANT.riverside, "guardian"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <CredentialList issuer={false} showLearner />
      </AppProviders>,
    );
    expect(
      await screen.findByRole("heading", { name: "Your children's credentials" }),
    ).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Issued credentials" });
    const rows = within(list).getAllByRole("listitem");
    const riverside = mockDb.issuedCredentials.filter((row) => row.tenantId === TENANT.riverside);
    expect(rows).toHaveLength(riverside.length);
    expect(within(list).getAllByText(/^Verification code [A-Z0-9]+$/)).toHaveLength(rows.length);
    for (const row of riverside) {
      expect(screen.queryByText(row.recipientIdentityHash, { exact: false })).toBeNull();
      if (row.proof)
        expect(screen.queryByText(row.proof.verificationMethod, { exact: false })).toBeNull();
    }
  });
});
