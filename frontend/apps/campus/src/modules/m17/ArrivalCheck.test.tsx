import { TENANT } from "@nexus/mocks";
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { persona, renderApp, TEST_MODULES } from "../../test/renderApp";
import { ArrivalCheck } from "./ArrivalCheck";
it("waits for the teacher to ask for a comparison", async () => {
  renderApp("/people", {
    as: persona(TENANT.riverside, "admin"),
    modules: [
      {
        ...TEST_MODULES[0]!,
        load: async () => ({
          default: () => <ArrivalCheck sessionId="example" labels={new Map()} />,
        }),
      },
    ],
  });
  expect(
    await screen.findByRole("button", { name: "Check arrivals" }, { timeout: 5000 }),
  ).toBeEnabled();
  expect(screen.queryByText(/Based on synced records/)).toBeNull();
});
