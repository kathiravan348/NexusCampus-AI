import { apiError, ISSUED_CREDENTIAL, mockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { RevokeCredentialDialog } from "./RevokeCredentialDialog";

function renderDialog(credentialId: string, credentialName: string) {
  signInAs(persona(TENANT.riverside, "admin"));
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RevokeCredentialDialog credentialId={credentialId} credentialName={credentialName} />
    </AppProviders>,
  );
}

describe("RevokeCredentialDialog", () => {
  it("names only the credential, validates a missing reason, counts characters and returns focus", async () => {
    const sent = vi.fn();
    server.use(
      http.post("*/api/v1/issued-credentials/:id/revoke", () => {
        sent();
        return apiError(500, "internal");
      }),
    );
    renderDialog(ISSUED_CREDENTIAL.rvMiaBadge, "Fractions Explorer Badge");
    const trigger = await screen.findByRole("button", { name: "Revoke" });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Revoke Fractions Explorer Badge? Public verification will show it as revoked. This cannot be undone.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/Mia/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText("0 of 300 characters")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke credential" }));
    expect(
      await within(dialog).findByText("Enter a reason to revoke this credential."),
    ).toBeInTheDocument();
    expect(sent).not.toHaveBeenCalled();

    const field = within(dialog).getByLabelText(/Revocation reason/);
    fireEvent.change(field, { target: { value: "   " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke credential" }));
    expect(sent).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: "Issued twice" } });
    expect(within(dialog).getByText("12 of 300 characters")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("revokes an issued credential and shows the 409 message on a second revoke", async () => {
    renderDialog(ISSUED_CREDENTIAL.rvMiaBadge, "Fractions Explorer Badge");
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    const first = await screen.findByRole("dialog");
    fireEvent.change(within(first).getByLabelText(/Revocation reason/), {
      target: { value: "Wrong term" },
    });
    fireEvent.click(within(first).getByRole("button", { name: "Revoke credential" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const updated = mockDb.issuedCredentials.find(
      (row) => row.id === ISSUED_CREDENTIAL.rvMiaBadge,
    )!;
    expect(updated.status).toBe("revoked");
    expect(updated.revokedReason).toBe("Wrong term");

    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    const second = await screen.findByRole("dialog");
    fireEvent.change(within(second).getByLabelText(/Revocation reason/), {
      target: { value: "Second try" },
    });
    fireEvent.click(within(second).getByRole("button", { name: "Revoke credential" }));
    expect(await within(second).findByRole("alert")).toHaveTextContent(
      "Already revoked or expired.",
    );
  });

  it("disables revoke offline with Connect to save and sends nothing", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderDialog(ISSUED_CREDENTIAL.rvMiaBadge, "Fractions Explorer Badge");
      expect(await screen.findByRole("button", { name: "Revoke" })).toBeDisabled();
      expect(screen.getByText("Connect to save")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
