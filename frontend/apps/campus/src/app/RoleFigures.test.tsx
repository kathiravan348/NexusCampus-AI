import type { HomeFigures } from "@nexus/contracts";
import { I18nProvider } from "@nexus/i18n";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoleFigures } from "./RoleFigures";

const state = vi.hoisted(() => ({ data: undefined as HomeFigures | undefined, isError: false }));
vi.mock("./RouteGuard", () => ({ useModuleAccess: () => ({ isVisible: () => true }) }));
vi.mock("@nexus/services", () => ({ useHomeFigures: () => state }));
vi.mock("./TenantRuntime", () => ({
  useRuntime: () => ({ locale: "en", timeZone: "Asia/Kolkata" }),
}));

const figure = { currency: null, previous: null, on: null, missing: 0 };
const money = { ...figure, moduleId: "M18", unit: "minor_units", currency: "USD", href: "/fees" };
const data: HomeFigures = {
  homes: [
    {
      home: "leader",
      figures: [
        {
          ...figure,
          code: "attendance",
          moduleId: "M17",
          unit: "percent",
          value: 91.26,
          previous: 94,
          on: "2026-12-24",
          missing: 2,
          href: "/attendance",
        },
        { ...money, code: "feesMonth", value: 120000, previous: 100000 },
        { ...money, code: "feesOverdue", value: 4500 },
      ] as HomeFigures["homes"][number]["figures"],
      series: [
        {
          code: "feesMonths",
          moduleId: "M18",
          unit: "minor_units",
          currency: "USD",
          points: [
            { on: "2026-11-01", value: 100000 },
            { on: "2026-12-01", value: 120000 },
          ],
        },
      ],
    },
  ],
  generatedAt: "2026-12-26T08:00:00Z",
};

function show(value: HomeFigures | undefined, trends = false, isError = false) {
  Object.assign(state, { data: value, isError });
  return render(
    <I18nProvider locale="en">
      <MemoryRouter>
        <RoleFigures trends={trends} />
      </MemoryRouter>
    </I18nProvider>,
  );
}

afterEach(cleanup);

describe("RoleFigures", () => {
  it("shows each figure with its change, its day and what is missing", () => {
    show(data);
    const link = screen.getByRole("link", { name: "Attendance on the last school day" });
    expect(link).toHaveAttribute("href", "/attendance");
    expect(screen.getByText("91.3%")).toBeVisible();
    expect(screen.getByText("Down from 94% on the school day before")).toBeVisible();
    expect(screen.getByText("For Dec 24, 2026")).toBeVisible();
    expect(screen.getByText("2 registers of this day are not handed in yet.")).toBeVisible();
    expect(screen.getByText("Up from $1,000.00 by this day last month")).toBeVisible();
    expect(screen.queryByText("Fees received in the last six months")).toBeNull();
  });

  it("adds the trends with their numbers in a table", () => {
    show(data, true);
    expect(
      screen.getByRole("heading", { name: "Fees received in the last six months" }),
    ).toBeVisible();
    expect(screen.getByRole("rowheader", { name: "Nov 2026", hidden: true })).toBeInTheDocument();
  });

  it("says when the figures may be old", () => {
    show(data, false, true);
    expect(screen.getByText("These figures could not be updated.")).toBeVisible();
  });

  it.each([
    ["there is no home", { ...data, homes: [] }],
    ["there is no answer", undefined],
  ])("shows nothing when %s", (_name, value) => {
    expect(show(value).container).toBeEmptyDOMElement();
  });
});
