import type { ModuleFigures as Figures } from "@nexus/contracts";
import { I18nProvider } from "@nexus/i18n";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ModuleFigures } from "./ModuleFigures";

const state = vi.hoisted(() => ({ data: undefined as Figures | undefined, isError: false }));
vi.mock("@nexus/services", () => ({ useModuleFigures: () => state }));
vi.mock("./RouteGuard", () => ({ useModuleAccess: () => ({ isVisible: () => true }) }));
vi.mock("./TenantRuntime", () => ({
  useRuntime: () => ({ locale: "en", timeZone: "Asia/Kolkata" }),
}));

const empty: Figures = {
  moduleId: "M21",
  figures: [],
  series: [],
  generatedAt: "2026-12-26T08:00:00Z",
};
const show = (data: Figures | undefined) => {
  state.data = data;
  return render(
    <I18nProvider locale="en">
      <ModuleFigures moduleId="M21" />
    </I18nProvider>,
  );
};

describe("ModuleFigures", () => {
  it("shows nothing without figures", () => {
    expect(show(undefined).container).toBeEmptyDOMElement();
    expect(show(empty).container).toBeEmptyDOMElement();
  });

  it("shows the figures without a link to the page they are on", () => {
    const figure = { moduleId: "M21", unit: "count", currency: null, previous: null } as const;
    const rest = { on: null, missing: 0, href: "/exams" } as const;
    show({ ...empty, figures: [{ ...figure, ...rest, code: "papersSoon", value: 3 }] });
    expect(screen.getByRole("region", { name: "At a glance" })).toHaveTextContent("3");
    expect(screen.getByText("Exam papers in the next 14 days")).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
