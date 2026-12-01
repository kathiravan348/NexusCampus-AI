import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CouponList } from "./CouponList";

describe("CouponList", () => {
  it("shows a percentage coupon limited to one product", async () => {
    signInAs(persona(TENANT.apex, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <CouponList />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Coupons" });
    const coupon = within(list).getByText("APEX10").closest("li")!;
    expect(within(coupon).getByText("10% off")).toBeInTheDocument();
    expect(await within(coupon).findByText("Foundation Algebra")).toBeInTheDocument();
    expect(within(coupon).getByText("Used 1 of 100 times")).toBeInTheDocument();
    expect(within(coupon).getByText("Active")).toBeInTheDocument();
  });
});
