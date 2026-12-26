import { TENANT } from "@nexus/mocks";
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { persona, renderApp, TEST_MODULES } from "../../test/renderApp";
import { ReaderTrial } from "./ReaderTrial";
it("waits for a trial date before comparing", async () => {
  renderApp("/people", {
    as: persona(TENANT.riverside, "admin"),
    modules: [
      {
        ...TEST_MODULES[0]!,
        load: async () => ({ default: () => <ReaderTrial deviceId="example" /> }),
      },
    ],
  });
  expect(await screen.findByLabelText("First day of trial", {}, { timeout: 5000 })).toHaveValue("");
});
