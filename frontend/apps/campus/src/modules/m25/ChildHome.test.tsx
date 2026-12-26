import type { ChildrenHome } from "@nexus/contracts";
import { I18nProvider } from "@nexus/i18n";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChildHome } from "./ChildHome";

const state = vi.hoisted(() => ({ data: undefined as ChildrenHome | undefined, isError: false }));
vi.mock("../../app/RouteGuard", () => ({ useModuleAccess: () => ({ isVisible: () => true }) }));
vi.mock("@nexus/services", () => ({ useChildrenHome: () => state }));
vi.mock("../../app/TenantRuntime", () => ({
  useRuntime: () => ({ locale: "en", timeZone: "Asia/Kolkata" }),
}));

const plain = { previous: null, on: null, missing: 0 };
const list: ChildrenHome = {
  children: [
    { learnerId: "lrn-1", waiting: [], checked: [], figures: [] },
    {
      learnerId: "lrn-2",
      waiting: [
        {
          code: "tripConsents",
          moduleId: "M66",
          count: 1,
          late: 0,
          oldestOn: "2027-01-09",
          urgency: "info",
          href: "/campus/trips",
        },
      ],
      checked: ["feesDue", "tripConsents"],
      figures: [
        {
          ...plain,
          code: "childAttendance",
          moduleId: "M17",
          value: 92.5,
          unit: "percent",
          currency: null,
          href: "/attendance",
        },
      ],
    },
  ],
  generatedAt: "2026-12-26T08:00:00Z",
};

function show(learnerId: string | undefined, data: ChildrenHome | undefined = list) {
  Object.assign(state, { data });
  return render(
    <I18nProvider locale="en">
      <MemoryRouter>
        <ChildHome learnerId={learnerId} />
      </MemoryRouter>
    </I18nProvider>,
  );
}

afterEach(cleanup);

describe("ChildHome", () => {
  it("shows what waits and the figures of the chosen child", () => {
    show("lrn-2");
    expect(screen.getByRole("link", { name: "Trips waiting for your answer" })).toHaveAttribute(
      "href",
      "/campus/trips",
    );
    expect(screen.getByRole("heading", { name: "At a glance" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Attendance in the last 30 days" })).toBeVisible();
    expect(screen.getByText("92.5%")).toBeVisible();
  });

  it.each([
    ["the child has no list", "lrn-1"],
    ["the child is not in the answer", "lrn-9"],
    ["no child is chosen", undefined],
  ])("shows nothing when %s", (_name, id) => {
    expect(show(id).container.textContent).toBe("");
  });
});
