import { COUPON, mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

function renderAs(tenant: string, role: string) {
  signInAs(persona(tenant, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CouponList />
    </AppProviders>,
  );
}

const coupon = (id: string) => mockDb.coupons.find((row) => row.id === id)!;

describe("CouponList writes", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("switches a coupon off and on again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T06:00:00Z"));
    renderAs(TENANT.apex, "admin");
    const list = await screen.findByRole("list", { name: "Coupons" });
    const row = within(list).getByText("APEX10").closest("li")!;
    fireEvent.click(await within(row).findByRole("button", { name: "Switch off" }));
    await waitFor(() => expect(coupon(COUPON.axPercent).active).toBe(false));
    fireEvent.click(await within(row).findByRole("button", { name: "Switch on" }));
    await waitFor(() => expect(coupon(COUPON.axPercent).active).toBe(true));
  });

  it("shows the fixed text when an expired coupon cannot be switched on", async () => {
    const index = mockDb.coupons.findIndex((row) => row.id === COUPON.axPercent);
    mockDb.coupons[index] = {
      ...mockDb.coupons[index]!,
      active: false,
      validUntil: "2026-11-30T23:59:59Z",
    };
    renderAs(TENANT.apex, "admin");
    const list = await screen.findByRole("list", { name: "Coupons" });
    const row = within(list).getByText("APEX10").closest("li")!;
    fireEvent.click(await within(row).findByRole("button", { name: "Switch on" }));
    expect(
      await within(row).findByText(
        "This coupon cannot be switched on: it has expired or has no redemptions left.",
      ),
    ).toBeInTheDocument();
    expect(coupon(COUPON.axPercent).active).toBe(false);
  });
});
