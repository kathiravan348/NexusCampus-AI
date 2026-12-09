import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/inventory";
const queued = "Queued — sends when you are back online";

function openInventory(role: "admin" | "teacher", db = freshDb()) {
  return renderApp(route, { as: persona(tenant, role), modules: MODULES, db });
}

function goOffline() {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  return () => {
    online.mockRestore();
    act(() => window.dispatchEvent(new Event("online")));
  };
}

function watchPosts() {
  const posts: string[] = [];
  const fetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    if ((init?.method ?? (input instanceof Request ? input.method : "GET")) === "POST") {
      const url = input instanceof Request ? input.url : String(input);
      const path = new URL(url).pathname;
      if (/^\/api\/v1\/(stock-|assets\/)/.test(path)) posts.push(path);
    }
    return fetch(input, init);
  });
  return posts;
}

async function openMovement() {
  fireEvent.click(await screen.findByRole("button", { name: "Record movement" }));
  return within(await screen.findByRole("dialog", { name: "Record movement" }));
}

function change(input: HTMLElement, value: string | number) {
  fireEvent.change(input, { target: { value: String(value) } });
}

function stockFixture() {
  const store = mockDb.inventoryStores.find(
    (row) => row.tenantId === tenant && row.code === "NORTH",
  )!;
  const item = mockDb.stockItems.find((row) => row.tenantId === tenant)!;
  const initial = mockDb.stockLevels.find(
    (row) => row.storeId === store.id && row.stockItemId === item.id,
  )!.onHand;
  return { store, item, initial };
}

async function onHand(storeName: string, quantity: number) {
  const levels = await screen.findByRole("list", { name: "Stock levels" });
  const card = within(levels)
    .getAllByRole("listitem")
    .find((row) => within(row).queryByText(`Store: ${storeName}`))!;
  expect(
    await within(card).findByText(new RegExp(`^On hand: ${quantity}( |$)`)),
  ).toBeInTheDocument();
}

async function openCounts() {
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Counts & audits" }));
  return within(await screen.findByRole("list", { name: "Stock counts" }));
}

async function confirm(name: string) {
  const dialog = await screen.findByRole("dialog", { name });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
}

afterEach(() => vi.restoreAllMocks());

describe("M57 inventory writes", () => {
  it("records a receipt, refreshes on-hand stock and explains an issue conflict", async () => {
    const { store, item, initial } = stockFixture();
    openInventory("admin");
    await onHand(store.name, initial);
    const form = await openMovement();
    change(form.getByRole("combobox", { name: "Store" }), store.id);
    change(form.getByRole("combobox", { name: "Stock item" }), item.id);
    change(form.getByRole("spinbutton", { name: "Quantity" }), 5);
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await onHand(store.name, initial + 5);

    const issue = await openMovement();
    change(issue.getByRole("combobox", { name: "Store" }), store.id);
    change(issue.getByRole("combobox", { name: "Stock item" }), item.id);
    change(issue.getByRole("combobox", { name: "Movement type" }), "issue");
    const recipient = await issue.findByRole("combobox", { name: "Staff member receiving stock" });
    const [activeStaff] = within(recipient)
      .getAllByRole<HTMLOptionElement>("option")
      .filter((option) => option.value);
    expect(activeStaff).toBeDefined();
    change(recipient, activeStaff!.value);
    change(issue.getByRole("spinbutton", { name: "Quantity" }), initial + 6);
    fireEvent.click(issue.getByRole("button", { name: "Save" }));
    expect(await issue.findByRole("alert")).toHaveTextContent(
      "There is not enough stock for this movement.",
    );
    fireEvent.click(issue.getByRole("button", { name: "Cancel" }));
    await onHand(store.name, initial + 5);
  });

  it("queues an offline receipt once and replays it after leaving the Stock tab", async () => {
    const { store, item, initial } = stockFixture();
    const posts = watchPosts();
    openInventory("admin");
    await onHand(store.name, initial);
    const form = await openMovement();
    const reconnect = goOffline();

    try {
      change(form.getByRole("combobox", { name: "Store" }), store.id);
      change(form.getByRole("combobox", { name: "Stock item" }), item.id);
      change(form.getByRole("spinbutton", { name: "Quantity" }), 4);
      const save = form.getByRole("button", { name: "Save" });
      act(() => {
        fireEvent.click(save);
        fireEvent.click(save);
      });
      expect(await screen.findByText(queued)).toBeInTheDocument();
      expect(posts).toHaveLength(0);
      await onHand(store.name, initial);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Assets" }));
    } finally {
      reconnect();
    }
    await waitFor(() => expect(posts).toEqual(["/api/v1/stock-movements"]), { timeout: 5000 });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Stock" }));
    await onHand(store.name, initial + 4);
    expect(posts).toEqual(["/api/v1/stock-movements"]);
  });

  it.each([
    ["Accept", "Accepted"],
    ["Edit quantity", "Edited"],
    ["Reject", "Rejected"],
  ])("records %s on a reorder suggestion only after confirmation", async (action, decision) => {
    const index = mockDb.stockReorderSuggestions.findIndex((row) => row.tenantId === tenant);
    mockDb.stockReorderSuggestions[index] = {
      ...mockDb.stockReorderSuggestions[index]!,
      decision: "pending",
      decidedQuantity: null,
      decidedByStaffProfileId: null,
      decidedAt: null,
    };
    const posts = watchPosts();
    openInventory("admin");
    fireEvent.click(await screen.findByRole("button", { name: action }));
    const dialog = await screen.findByRole("dialog", { name: action });
    const form = within(dialog);
    if (decision === "Edited") change(form.getByRole("spinbutton", { name: "Quantity" }), 34);
    expect(form.getByText("This decision does not raise a requisition.")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    fireEvent.click(form.getByRole("button", { name: "Confirm" }));
    expect(await screen.findByText(decision)).toBeInTheDocument();
    if (decision === "Edited") {
      expect(await screen.findByText(/Decided quantity: 34/)).toBeInTheDocument();
    }
    expect(posts).toHaveLength(1);
  });

  it("lets a teacher count and submit for a different staff member to approve", async () => {
    const { store, item, initial } = stockFixture();
    const counted = initial + 3;
    const extra = { ...item, id: crypto.randomUUID(), sku: "TEST-EXTRA", name: "Extra stock item" };
    mockDb.stockItems.push(extra);
    const posts = watchPosts();

    const admin = openInventory("admin");
    await openCounts();
    fireEvent.click(await screen.findByRole("button", { name: "Plan count" }));
    const plan = within(await screen.findByRole("dialog", { name: "Plan count" }));
    change(plan.getByRole("combobox", { name: "Store" }), store.id);
    change(plan.getByLabelText(/^Count date/), "2026-12-20");
    fireEvent.click(plan.getByRole("button", { name: "Save" }));
    const planned = await screen.findByText("Planned");
    const countId = mockDb.stockCounts.find(
      (count) => count.storeId === store.id && count.scheduledOn === "2026-12-20",
    )!.id;
    expect(planned).toBeInTheDocument();
    admin.unmount();
    posts.length = 0;

    const db = freshDb();
    const teacher = openInventory("teacher", db);
    await screen.findByRole("list", { name: "Stock levels" });
    expect(screen.queryByRole("button", { name: "Record movement" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Reorder suggestions" })).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Assets" }));
    const assets = within(await screen.findByRole("list", { name: "Asset register" }));
    fireEvent.click(assets.getAllByRole("button", { name: "View details" })[0]!);
    await screen.findByRole("heading", { name: "Asset details" });
    expect(screen.queryByRole("button", { name: "Change status" })).not.toBeInTheDocument();

    const counts = await openCounts();
    expect(screen.queryByRole("button", { name: "Plan count" })).not.toBeInTheDocument();
    expect(counts.queryByRole("button", { name: "Cancel count" })).not.toBeInTheDocument();
    fireEvent.click(counts.getByRole("button", { name: "Start" }));
    const counting = await counts.findByText("Counting");
    let card = within(counting.closest("li")!);
    fireEvent.click(card.getByRole("button", { name: "View details" }));
    fireEvent.click(await card.findByRole("button", { name: "Record count" }));
    let form = within(await screen.findByRole("dialog", { name: "Record count" }));
    change(form.getByRole("combobox", { name: "Stock item" }), item.id);
    await form.findByText(`Expected: ${initial}`);
    change(form.getByRole("spinbutton", { name: "Counted quantity" }), counted);
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(
      await form.findByText(/Enter a note when the counted quantity differs/),
    ).toBeInTheDocument();
    expect(posts).toHaveLength(1);
    change(form.getByRole("textbox", { name: "Count note" }), "Recounted sealed packs");
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(await card.findByText(`Counted: ${counted}`)).toBeInTheDocument();

    fireEvent.click(await card.findByRole("button", { name: "Record count" }));
    form = within(await screen.findByRole("dialog", { name: "Record count" }));
    await form.findByText("Expected: 0");
    const reconnect = goOffline();
    try {
      change(form.getByRole("combobox", { name: "Stock item" }), extra.id);
      change(form.getByRole("spinbutton", { name: "Counted quantity" }), 0);
      const save = form.getByRole("button", { name: "Save" });
      act(() => {
        fireEvent.click(save);
        fireEvent.click(save);
      });
      await card.findByText(queued);
      const entries = await db.outbox.toArray();
      expect(entries.map(({ operation }) => operation)).toEqual(["stock.countLine"]);
      expect(card.getByRole("button", { name: "Submit" })).toBeDisabled();
      expect(card.getByText("Connect to save")).toBeInTheDocument();
      expect(posts).toHaveLength(2);
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Stock" }));
    } finally {
      reconnect();
    }

    await waitFor(() => expect(posts).toHaveLength(3), { timeout: 5000 });
    const reopened = await openCounts();
    card = within((await reopened.findByText("Counting")).closest("li")!);
    fireEvent.click(card.getByRole("button", { name: "View details" }));
    expect(await card.findByText("Counted: 0")).toBeInTheDocument();
    await waitFor(() => expect(card.getByRole("button", { name: "Submit" })).toBeEnabled(), {
      timeout: 5000,
    });
    fireEvent.click(card.getByRole("button", { name: "Submit" }));
    await confirm("Submit");
    expect(await card.findByText("Submitted")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(posts).toEqual([
      `/api/v1/stock-counts/${countId}/status`,
      "/api/v1/stock-count-lines",
      "/api/v1/stock-count-lines",
      `/api/v1/stock-counts/${countId}/status`,
    ]);
    teacher.unmount();

    openInventory("admin");
    const review = await openCounts();
    const scheduled = await review.findByText("Scheduled on: 20 Dec 2026");
    const reviewCard = within(scheduled.closest("li")!);
    const approve = await reviewCard.findByRole("button", { name: "Approve" });
    fireEvent.click(approve);
    await confirm("Approve");
    expect(await reviewCard.findByText("Approved")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Stock" }));
    await onHand(store.name, counted);
  });

  it("requires a date and explicit confirmation to dispose of an asset", async () => {
    const posts = watchPosts();
    openInventory("admin");
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Assets" }));
    const list = await screen.findByRole("list", { name: "Asset register" });
    const card = within(within(list).getByText("Tag: RV-PROJECTOR").closest("li")!);
    fireEvent.click(card.getByRole("button", { name: "View details" }));
    fireEvent.click(await card.findByRole("button", { name: "Change status" }));
    const form = within(await screen.findByRole("dialog", { name: "Change status" }));
    change(form.getByRole("combobox", { name: "Asset status" }), "disposed");
    change(form.getByLabelText(/^Disposed on/), "2026-12-20");
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(posts).toHaveLength(0);
    await confirm("Confirm disposal");
    expect(await card.findByText("Disposed")).toBeInTheDocument();
    expect(await card.findByText("Disposed on")).toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Change status" })).not.toBeInTheDocument();
    expect(posts).toHaveLength(1);
  });
});
