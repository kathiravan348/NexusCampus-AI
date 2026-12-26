import { GATE_LOG, GATE_RESTRICTION, mockDb, TENANT, VISITOR_PASS } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as xlsx from "../../app/xlsx";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/campus/visitors";
const title = "Visitors & gate";
const T = { timeout: 5000 } as const;

const nameOf = (passId: string) => mockDb.visitorPasses.find((p) => p.id === passId)!.visitorName;

function requested(calls: readonly (readonly unknown[])[], path: string): boolean {
  return calls.some(([request]) => {
    const url = request instanceof Request ? request.url : String(request);
    return url.includes(path);
  });
}

describe("VisitorsGatePage (M60)", () => {
  it("shows passes with document tails only, filters by status and never renders a phone", async () => {
    const contractor = mockDb.visitorPasses.find((p) => p.id === VISITOR_PASS.rvContractor)!;
    contractor.visitorPhone = "+447700900555";
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: title, level: 1 }, T)).toBeVisible();
    for (const tab of ["Visitors", "Gate log", "Restrictions"]) {
      expect(await screen.findByRole("tab", { name: tab }, T)).toBeVisible();
    }
    const list = await screen.findByRole("list", { name: "Visitors" }, T);
    const card = within(list).getByRole("heading", { name: contractor.visitorName }).closest("li")!;
    expect(card).toHaveTextContent("Driving licence ending 7Q21");
    expect(document.body).not.toHaveTextContent("+447700900555");

    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "denied" } });
    expect(
      await screen.findByRole("heading", { name: nameOf(VISITOR_PASS.rvDenied) }, T),
    ).toBeVisible();
    await waitFor(
      () =>
        expect(
          screen.queryByRole("heading", { name: contractor.visitorName }),
        ).not.toBeInTheDocument(),
      T,
    );
  });

  it("shows the gate log without a learner's name, with plates and visitor names", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate log" }, T));
    const list = await screen.findByRole("list", { name: "Gate log" }, T);
    expect(await within(list).findAllByText(nameOf(VISITOR_PASS.rvContractor), {}, T)).toHaveLength(
      2,
    );
    expect(within(list).getByText("RV12 KTE")).toBeVisible();
    expect(within(list).getAllByText("Learner").length).toBeGreaterThan(0);
    const learnerEntry = mockDb.gateLogEntries.find((e) => e.id === GATE_LOG.rvLearnerOut)!;
    const profile = mockDb.roleProfiles.find((p) => p.id === learnerEntry.subjectRefId)!;
    const person = mockDb.people.find((p) => p.id === profile.personId)!;
    for (const part of person.legalName.split(" ")) expect(list).not.toHaveTextContent(part);
    expect(list).not.toHaveTextContent(learnerEntry.subjectRefId!);
  });

  it("lists pending visitors and exports only masked rows matching the subject", async () => {
    const save = vi.spyOn(xlsx, "downloadXlsx").mockImplementation(() => undefined);
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate log" }, T));
      fireEvent.change(await screen.findByLabelText("Visitor status", {}, T), {
        target: { value: "pre_registered" },
      });
      expect(await screen.findByText(nameOf(VISITOR_PASS.rvPreRegistered), {}, T)).toBeVisible();
      fireEvent.change(screen.getByLabelText("Who"), { target: { value: "learner" } });
      fireEvent.click(await screen.findByRole("button", { name: "Download register in Excel" }, T));
      await waitFor(() => expect(save).toHaveBeenCalledOnce(), T);
      const rows = save.mock.calls[0]![1].slice(1);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row[1] === "Learner")).toBe(true);
      const entry = mockDb.gateLogEntries.find((e) => e.id === GATE_LOG.rvLearnerOut)!;
      expect(JSON.stringify(rows)).not.toContain(entry.subjectRefId!);
    } finally {
      save.mockRestore();
    }
  });

  it("prints one anonymous late slip for a learner arrival", async () => {
    const entries = mockDb.gateLogEntries;
    const source = entries.find((e) => e.id === GATE_LOG.rvLearnerOut)!;
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const start = entries.length;
    try {
      entries.push({ ...source, id: "test-in", direction: "in" });
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate log" }, T));
      fireEvent.click(await screen.findByRole("button", { name: "Late slip" }, T));
      await waitFor(() => expect(print).toHaveBeenCalledOnce(), T);
      expect(document.body).not.toHaveTextContent(source.subjectRefId!);
    } finally {
      entries.splice(start);
      print.mockRestore();
    }
  });

  it("refuses a late slip when the arrival was corrected", async () => {
    const entries = mockDb.gateLogEntries;
    const source = entries.find((e) => e.id === GATE_LOG.rvLearnerOut)!;
    const start = entries.length;
    try {
      entries.push(
        { ...source, id: "test-arrival", direction: "in" },
        { ...source, id: "test-correction", correctsEntryId: "test-arrival" },
      );
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate log" }, T));
      fireEvent.click(await screen.findByRole("button", { name: "Late slip" }, T));
      expect(await screen.findByRole("alert", {}, T)).toBeVisible();
    } finally {
      entries.splice(start);
    }
  });

  it("marks corrections and hides ended restrictions until Active only is off", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Gate log" }, T));
    const log = await screen.findByRole("list", { name: "Gate log" }, T);
    expect(await within(log).findByText("Corrects an earlier entry", {}, T)).toBeVisible();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Restrictions" }));
    const ended = mockDb.gateRestrictions.find((r) => r.id === GATE_RESTRICTION.nbDenyEntryEnded)!;
    const active = mockDb.gateRestrictions.find((r) => r.id === GATE_RESTRICTION.nbDenyEntry)!;
    const list = await screen.findByRole("list", { name: "Restrictions" }, T);
    expect(await within(list).findByRole("heading", { name: active.subjectName }, T)).toBeVisible();
    expect(
      within(list).queryByRole("heading", { name: ended.subjectName }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Active only" }));
    const all = await screen.findByRole("list", { name: "Restrictions" }, T);
    const endedCard = (
      await within(all).findByRole("heading", { name: ended.subjectName }, T)
    ).closest("li")!;
    expect(endedCard).toHaveTextContent("Ended");
  });

  it("gives teachers passes and restrictions but never the gate log", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    try {
      renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
      expect(await screen.findByRole("tab", { name: "Visitors" }, T)).toBeVisible();
      expect(screen.getByRole("tab", { name: "Restrictions" })).toBeVisible();
      expect(screen.queryByRole("tab", { name: "Gate log" })).not.toBeInTheDocument();
      await screen.findByRole("list", { name: "Visitors" }, T);
      expect(requested(fetch.mock.calls, "/gate-log")).toBe(false);
    } finally {
      fetch.mockRestore();
    }
  });

  it("gives a guardian no menu entry and No access on the route", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" }, T)).toBeVisible();
    expect(screen.queryByRole("link", { name: title })).not.toBeInTheDocument();
  });
});
