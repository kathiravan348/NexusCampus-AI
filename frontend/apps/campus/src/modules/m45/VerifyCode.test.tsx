import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { VerifyCode } from "./VerifyCode";

describe("VerifyCode", () => {
  it("answers revoked and expired codes with dates and no holder", async () => {
    const revoked = mockDb.credentialVerifications.find((row) => row.result === "revoked")!;
    const expired = mockDb.credentialVerifications.find((row) => row.result === "expired")!;
    signInAs(persona(TENANT.northbridge, "learner"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <VerifyCode />
      </AppProviders>,
    );
    const input = await screen.findByLabelText("Verification code");
    expect(screen.getByRole("button", { name: "Check" })).toBeDisabled();
    fireEvent.change(input, { target: { value: revoked.verificationCode } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Revoked")).toBeInTheDocument();
    expect(screen.getByText(/^Issued on /)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: expired.verificationCode } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText("Expired")).toBeInTheDocument();
    expect(screen.getByText(/^Expires on /)).toBeInTheDocument();
    expect(screen.getByRole("status")).not.toHaveTextContent(/Oliver|Jordan|Mia/);
  });
});
