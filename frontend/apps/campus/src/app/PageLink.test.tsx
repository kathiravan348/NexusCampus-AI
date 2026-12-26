import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleEntry } from "./modules";
import { PageLink } from "./PageLink";

vi.mock("./RouteGuard", () => ({
  useModuleAccess: () => ({ isVisible: (entry: ModuleEntry) => entry.path === "fees" }),
}));

const show = (to: string) =>
  render(
    <MemoryRouter>
      <PageLink to={to} className="">
        Name
      </PageLink>
    </MemoryRouter>,
  );

afterEach(cleanup);

describe("PageLink", () => {
  it.each(["/fees", "/some/other-page"])("links to %s", (to) => {
    show(to);
    expect(screen.getByRole("link", { name: "Name" })).toHaveAttribute("href", to);
  });

  it("shows the text without a link when the viewer may not open the page", () => {
    show("/attendance");
    expect(screen.getByText("Name")).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
