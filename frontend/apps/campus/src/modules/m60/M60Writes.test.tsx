import { LEARNER, mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/visitors";
const T = { timeout: 5000 } as const;

function setOnline(spy: ReturnType<typeof vi.spyOn>, value: boolean) {
  spy.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

describe("M60 writes (Visitors & gate)", () => {
  it("pre-registers a guest, checks in with last 4 only, checks out, and denies another without leaking reason", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    const trigger = await screen.findByRole("button", { name: "Pre-register visitor" });
    fireEvent.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: "Pre-register visitor" });
    // Validation errors appear under required fields
    fireEvent.click(within(dialog).getByRole("button", { name: "Pre-register" }));
    expect(await within(dialog).findByText("Enter the visitor's name.")).toBeVisible();

    fireEvent.change(within(dialog).getByLabelText(/Visitor name/), {
      target: { value: "Priya Menon" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Purpose of visit/), {
      target: { value: "Guest lecture" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Expected from/), {
      target: { value: "2026-12-18T10:00" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Expected until/), {
      target: { value: "2026-12-18T12:00" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Pre-register" }));

    const createdNotice = await screen.findByText("Visitor pre-registered");
    expect(createdNotice.textContent).not.toContain("Priya");

    const list = await screen.findByRole("list", { name: "Visitors" });
    const card = (await within(list).findByRole("heading", { name: "Priya Menon" })).closest("li")!;
    expect(card).toHaveTextContent("Expected");

    // Check in with passport ending 4K2P
    fireEvent.click(within(card).getByRole("button", { name: "Check in" }));
    const checkInDialog = await screen.findByRole("dialog", { name: "Check in visitor" });
    fireEvent.change(within(checkInDialog).getByLabelText(/ID document kind/), {
      target: { value: "passport" },
    });
    fireEvent.change(within(checkInDialog).getByLabelText(/Last 4 characters/), {
      target: { value: "4K2P" },
    });
    fireEvent.change(within(checkInDialog).getByLabelText(/Badge number/), {
      target: { value: "NB-42" },
    });
    fireEvent.click(within(checkInDialog).getByRole("button", { name: "Check in" }));

    expect(await screen.findByText("Visitor checked in")).toBeVisible();
    await waitFor(() => {
      const updated = within(list).getByRole("heading", { name: "Priya Menon" }).closest("li")!;
      expect(updated).toHaveTextContent("On site");
      expect(updated).toHaveTextContent("Passport ending 4K2P");
      expect(updated).toHaveTextContent("Badge NB-42");
    }, T);

    // Check out
    const onSiteCard = within(list).getByRole("heading", { name: "Priya Menon" }).closest("li")!;
    fireEvent.click(within(onSiteCard).getByRole("button", { name: "Check out" }));
    expect(await screen.findByText("Visitor checked out")).toBeVisible();
    await waitFor(() => {
      const leftCard = within(list).getByRole("heading", { name: "Priya Menon" }).closest("li")!;
      expect(leftCard).toHaveTextContent("Left");
      expect(within(leftCard).queryByRole("button")).not.toBeInTheDocument();
    }, T);

    // Pre-register a second guest and deny with a reason (reason never in toast)
    fireEvent.click(screen.getByRole("button", { name: "Pre-register visitor" }));
    const dialog2 = await screen.findByRole("dialog", { name: "Pre-register visitor" });
    fireEvent.change(within(dialog2).getByLabelText(/Visitor name/), {
      target: { value: "Rohan Das" },
    });
    fireEvent.change(within(dialog2).getByLabelText(/Purpose of visit/), {
      target: { value: "Unscheduled drop-in" },
    });
    fireEvent.change(within(dialog2).getByLabelText(/Expected from/), {
      target: { value: "2026-12-18T14:00" },
    });
    fireEvent.change(within(dialog2).getByLabelText(/Expected until/), {
      target: { value: "2026-12-18T15:00" },
    });
    fireEvent.click(within(dialog2).getByRole("button", { name: "Pre-register" }));

    const denyCard = (await within(list).findByRole("heading", { name: "Rohan Das" })).closest(
      "li",
    )!;
    fireEvent.click(within(denyCard).getByRole("button", { name: "Deny" }));
    const denyDialog = await screen.findByRole("dialog", { name: "Deny entry" });
    fireEvent.change(within(denyDialog).getByLabelText(/Reason/), {
      target: { value: "Secret refusal reason 991" },
    });
    fireEvent.click(within(denyDialog).getByRole("button", { name: "Deny entry" }));

    const deniedToast = await screen.findByText("Entry denied");
    expect(deniedToast.textContent).not.toContain("Secret refusal reason 991");
    expect(deniedToast.textContent).not.toContain("Rohan");
  });

  it("records a vehicle entry and correction, queues offline gate entry once, and never exposes learners", async () => {
    const admin = persona(TENANT.northbridge, "admin");
    const db = freshDb();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: admin, modules: MODULES, db });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate log" }));
      const log = await screen.findByRole("list", { name: "Gate log" });

      // Record vehicle entry online
      fireEvent.click(screen.getByRole("button", { name: "Record entry" }));
      const form = await screen.findByRole("dialog", { name: "Record gate entry" });
      const subjectSelect = within(form).getByLabelText<HTMLSelectElement>(/Subject/);
      const optionValues = Array.from(subjectSelect.options).map((o) => o.value);
      expect(optionValues).toEqual(["visitor", "vehicle"]);
      expect(form.textContent).not.toContain("Learner");

      fireEvent.change(subjectSelect, { target: { value: "vehicle" } });
      fireEvent.change(within(form).getByLabelText(/Vehicle plate/), {
        target: { value: "nb99 xyz" },
      });
      fireEvent.click(within(form).getByRole("button", { name: "Save entry" }));

      const recordedToast = await screen.findByText("Entry recorded");
      expect(recordedToast.textContent).not.toContain("NB99");
      const vehicleRow = (await within(log).findByText("NB99 XYZ")).closest("li")!;

      // Correct the vehicle entry
      fireEvent.click(within(vehicleRow).getByRole("button", { name: "Correct" }));
      const correctDialog = await screen.findByRole("dialog", { name: "Correct gate entry" });
      fireEvent.change(within(correctDialog).getByLabelText(/Vehicle plate/), {
        target: { value: "NB99 XZA" },
      });
      fireEvent.click(within(correctDialog).getByRole("button", { name: "Save entry" }));
      const correctedRow = (await within(log).findByText("NB99 XZA")).closest("li")!;
      expect(correctedRow).toHaveTextContent("Corrects an earlier entry");

      // Offline gate entry queues and sends exactly once on reconnect
      const countNbLog = () =>
        mockDb.gateLogEntries.filter((e) => e.tenantId === TENANT.northbridge).length;
      const beforeOffline = countNbLog();
      fetchSpy.mockClear();

      setOnline(online, false);
      fireEvent.click(screen.getByRole("button", { name: "Record entry" }));
      const offForm = await screen.findByRole("dialog", { name: "Record gate entry" });
      fireEvent.change(within(offForm).getByLabelText(/Subject/), {
        target: { value: "vehicle" },
      });
      fireEvent.change(within(offForm).getByLabelText(/Vehicle plate/), {
        target: { value: "NB00 OFF" },
      });
      fireEvent.click(within(offForm).getByRole("button", { name: "Save entry" }));

      const queuedToast = await screen.findByText("Saved on this device — sends when back online");
      expect(queuedToast.textContent).not.toContain("NB00");
      expect(countNbLog()).toBe(beforeOffline);

      setOnline(online, true);
      await waitFor(() => expect(countNbLog()).toBe(beforeOffline + 1), T);
      const gatePosts = fetchSpy.mock.calls.filter(([req, init]) => {
        const url = req instanceof Request ? req.url : String(req);
        const method = req instanceof Request ? req.method : init?.method;
        return url.includes("/gate-log") && method === "POST";
      });
      expect(gatePosts).toHaveLength(1);
    } finally {
      fetchSpy.mockRestore();
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("adds and ends a deny_entry restriction and disables pass and restriction buttons offline", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Restrictions" }));
      await screen.findByRole("list", { name: "Restrictions" });

      fireEvent.click(screen.getByRole("button", { name: "Add restriction" }));
      const addDialog = await screen.findByRole("dialog", { name: "Add gate restriction" });
      fireEvent.change(within(addDialog).getByLabelText(/Person's name/), {
        target: { value: "Vikram Rao" },
      });
      fireEvent.change(within(addDialog).getByLabelText(/Note/), {
        target: { value: "Escort from reception only." },
      });
      fireEvent.change(within(addDialog).getByLabelText(/Active from/), {
        target: { value: "2026-12-01" },
      });
      fireEvent.click(within(addDialog).getByRole("button", { name: "Add restriction" }));

      const addedToast = await screen.findByText("Restriction added");
      expect(addedToast.textContent).not.toContain("Vikram");

      const list = await screen.findByRole("list", { name: "Restrictions" });
      const row = (await within(list).findByRole("heading", { name: "Vikram Rao" })).closest("li")!;
      fireEvent.click(within(row).getByRole("button", { name: "End restriction" }));
      const endDialog = await screen.findByRole("dialog", { name: "End restriction" });
      fireEvent.change(within(endDialog).getByLabelText(/End date/), {
        target: { value: "2026-12-10" },
      });
      fireEvent.click(within(endDialog).getByRole("button", { name: "End restriction" }));
      expect(await screen.findByText("Restriction ended")).toBeVisible();

      // Offline: restriction and pass buttons disabled with "Needs a connection"
      setOnline(online, false);
      expect(screen.getByRole("button", { name: "Add restriction" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Visitors" }));
      expect(await screen.findByRole("button", { name: "Pre-register visitor" })).toBeDisabled();
      expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
    } finally {
      online.mockRestore();
      act(() => window.dispatchEvent(new Event("online")));
    }
  });

  it("hides all write controls from teachers and denies guardians", async () => {
    // The teacher works at the campus of this learner (NEX-882).
    mockDb.gateRestrictions = mockDb.gateRestrictions.map((row) =>
      row.tenantId === TENANT.riverside ? { ...row, learnerId: LEARNER.rvElla } : row,
    );
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const view = renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
      await screen.findByRole("list", { name: "Visitors" });
      expect(
        screen.queryByRole("button", { name: "Pre-register visitor" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Check in" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Check out" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Deny" })).not.toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Restrictions" }));
      await screen.findByRole("list", { name: "Restrictions" });
      expect(screen.queryByRole("button", { name: "Add restriction" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "End restriction" })).not.toBeInTheDocument();

      const posts = fetchSpy.mock.calls.filter(([req, init]) => {
        const method = req instanceof Request ? req.method : init?.method;
        return method === "POST";
      });
      expect(posts).toHaveLength(0);
      view.unmount();

      renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" })).toBeVisible();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
