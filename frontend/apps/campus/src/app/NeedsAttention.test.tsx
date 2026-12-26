import type { Attention } from "@nexus/contracts";
import { I18nProvider } from "@nexus/i18n";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NeedsAttention } from "./NeedsAttention";

const state = vi.hoisted(() => ({ data: undefined as Attention | undefined, isError: false }));
vi.mock("./RouteGuard", () => ({ useModuleAccess: () => ({ isVisible: () => true }) }));
vi.mock("@nexus/services", () => ({ useAttention: () => state }));
vi.mock("./TenantRuntime", () => ({
  useRuntime: () => ({ locale: "en", timeZone: "Asia/Kolkata" }),
}));

const list: Attention = {
  entries: [
    {
      code: "registers",
      moduleId: "M17",
      count: 3,
      late: 1,
      oldestOn: "2026-12-20",
      urgency: "warning",
      href: "/attendance",
    },
    {
      code: "applications",
      moduleId: "M12",
      count: 1200,
      late: 0,
      oldestOn: null,
      urgency: "info",
      href: "/admissions",
    },
  ],
  checked: ["registers", "applications"],
  generatedAt: "2026-12-26T08:00:00Z",
};

function show(data: Attention | undefined, isError = false) {
  Object.assign(state, { data, isError });
  return render(
    <I18nProvider locale="en">
      <MemoryRouter>
        <NeedsAttention />
      </MemoryRouter>
    </I18nProvider>,
  );
}

afterEach(cleanup);

describe("NeedsAttention", () => {
  it("links each kind of work with its reason, number and urgency", () => {
    show(list);
    expect(screen.getByRole("heading", { name: "Needs your attention" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Attendance registers to finish" })).toHaveAttribute(
      "href",
      "/attendance",
    );
    expect(screen.getByText("1 is late. Earliest date: Dec 20, 2026")).toBeVisible();
    expect(screen.getByText("Late")).toBeVisible();
    expect(screen.getByText("1,200")).toBeVisible();
    expect(screen.getByText("Waiting for you")).toBeVisible();
    expect(screen.getByText(/^As of/)).toBeVisible();
  });

  it("says when nothing waits, and when the list may be old", () => {
    show({ ...list, entries: [] }, true);
    expect(screen.getByText("Nothing is waiting for you.")).toBeVisible();
    expect(screen.getByText("This list could not be updated.")).toBeVisible();
  });

  it.each([
    ["nothing was checked", { ...list, entries: [], checked: [] }],
    ["there is no answer", undefined],
  ])("shows nothing when %s", (_name, data) => {
    expect(show(data).container).toBeEmptyDOMElement();
  });
});
