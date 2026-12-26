import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

afterEach(() => resetMockDb());
const T = { timeout: 10000 };

it("lists a stop without a place until a manager types its coordinates", async () => {
  const route = mockDb.transportRoutes.find((r) => r.tenantId === TENANT.northbridge && r.active)!;
  const stop = [...route.stops].sort((a, b) => a.order - b.order)[0]!;
  const { id, name } = stop;
  Object.assign(stop, { latitude: 0, longitude: 0 });
  renderApp("/campus/transport", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
  const notice = (await screen.findByText("1 stop has no place yet", {}, T)).closest("div")!;
  expect(within(notice).getByText(new RegExp(name))).toBeVisible();
  fireEvent.click(within(notice).getByRole("button", { name: "Edit" }));
  const dialog = await screen.findByRole("dialog", {}, T);
  const latitude = within(dialog).getByLabelText("Latitude of stop 1");
  expect(latitude).toHaveValue("");
  fireEvent.change(latitude, { target: { value: "120" } });
  expect(within(dialog).getByText(/Enter both values/)).toBeVisible();
  fireEvent.change(latitude, { target: { value: "42.7001, -73.9" } });
  expect(within(dialog).getByLabelText("Longitude of stop 1")).toHaveValue("-73.9");
  fireEvent.click(within(dialog).getByRole("button", { name: "Save route" }));
  await waitFor(() => expect(screen.queryByText("1 stop has no place yet")).toBeNull(), T);
  const saved = mockDb.transportRoutes.find((r) => r.id === route.id)!.stops;
  expect(saved.find((s) => s.id === id)).toMatchObject({ latitude: 42.7001, longitude: -73.9 });
}, 30000);

it("does not show the list to people who cannot change routes", async () => {
  const route = mockDb.transportRoutes.find((r) => r.tenantId === TENANT.northbridge && r.active)!;
  Object.assign(route.stops[0]!, { latitude: 0, longitude: 0 });
  renderApp("/campus/transport", { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
  await screen.findByText(new RegExp(route.name), {}, T);
  expect(screen.queryByText(/no place yet/)).toBeNull();
}, 20000);
