import { I18nProvider } from "@nexus/i18n";
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { appRoutes } from "../app/router";
import { RouteError } from "./RouteError";

afterEach(() => vi.restoreAllMocks());

it("offers a reload in place of the raw error of a screen that did not load", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const fail = () => {
    throw new TypeError("Failed to fetch dynamically imported module: /assets/x.js");
  };
  const Broken = () => fail();
  const router = createMemoryRouter([
    { path: "/", element: <Broken />, errorElement: <RouteError /> },
  ]);
  render(
    <I18nProvider locale="en">
      <RouterProvider router={router} />
    </I18nProvider>,
  );
  expect(await screen.findByRole("heading", { name: "This page did not open" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Reload" })).toBeEnabled();
  expect(screen.queryByText(/dynamically imported/)).toBeNull();
});

it("covers every route, so no screen can show the raw error", () => {
  const routes = appRoutes();
  expect(routes.every((route) => route.errorElement)).toBe(true);
  const screens = routes.flatMap((route) => route.children ?? []).filter((r) => r.path !== "*");
  expect(screens.filter((route) => !route.index).every((route) => route.errorElement)).toBe(true);
});
