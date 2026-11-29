import { TENANT, mockDb, roleId } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { LOCALE_STORAGE_KEY } from "../../app/TenantRuntime";
import { persona, renderApp } from "../../test/renderApp";

const route = "/teaching/proctoring";
const tenant = TENANT.northbridge;

function openReview(search = "") {
  const teacher = mockDb.roles.find((row) => row.id === roleId(tenant, "teacher"))!;
  if (!teacher.permissions.includes("m34.flag.review")) teacher.permissions.push("m34.flag.review");
  return renderApp(route + search, { as: persona(tenant, "teacher"), modules: MODULES });
}

describe("ProctoringReviewPage", () => {
  it.each(["learner", "guardian"] as const)(
    "hides the route and menu entry from a %s",
    async (role) => {
      const entitlement = mockDb.entitlements.find(
        (row) => row.moduleId === "M34" && row.tenantId === tenant,
      )!;
      mockDb.entitlements = mockDb.entitlements.filter(
        (row) => row.tenantId !== TENANT.riverside || row.moduleId !== "M34",
      );
      mockDb.entitlements.push({ ...entitlement, tenantId: TENANT.riverside });
      renderApp(route, { as: persona(TENANT.riverside, role), modules: MODULES });
      expect(await screen.findByRole("heading", { name: "No access" })).toBeVisible();
      expect(screen.queryByRole("link", { name: "Proctoring review" })).toBeNull();
    },
  );

  it("rejects a foreign session before mounting either review panel", async () => {
    const foreign = mockDb.proctoringSessions.find((row) => row.tenantId !== tenant)!;
    openReview("?session=" + foreign.id);
    expect(await screen.findByRole("heading", { name: "Session not found" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Flags" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Identity check" })).toBeNull();
  });

  it("retries a failed list and displays the empty state", async () => {
    mockDb.proctoringSessions = mockDb.proctoringSessions.filter((row) => row.tenantId !== tenant);
    server.use(
      http.get(
        "*/api/v1/proctoring-sessions",
        () => HttpResponse.json({ error: { code: "internal", message: "fail" } }, { status: 500 }),
        { once: true },
      ),
    );
    openReview();
    expect(await screen.findByText("Proctoring sessions could not be loaded.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No proctoring sessions yet")).toBeVisible();
    expect(screen.getByRole("note")).toBeInTheDocument();
  });

  it("shows the winning decision after a conflicting flag review", async () => {
    const flag = mockDb.proctoringFlags.find(
      (row) => row.tenantId === tenant && row.review === "pending",
    )!;
    openReview("?session=" + flag.sessionId);
    const row = within((await screen.findByText(flag.reason)).closest("li")!);
    const dismiss = row.getByRole("button", { name: "Dismiss" });
    const staff = mockDb.roleProfiles.find(
      (profile) => profile.tenantId === tenant && profile.kind === "staff",
    )!;
    Object.assign(flag, {
      review: "upheld",
      reviewNote: "Decision by another reviewer",
      reviewedByStaffProfileId: staff.id,
      reviewedAt: flag.occurredAt,
    });
    fireEvent.click(dismiss);
    expect(await row.findByText("Already reviewed")).toBeVisible();
    expect(await row.findByText("Decision by another reviewer")).toBeVisible();
    expect(row.queryByRole("button", { name: "Uphold" })).toBeNull();
  });

  it("renders the heading through the pseudo-locale", async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify({ [tenant]: "en-XA" }));
    openReview();
    expect(await screen.findByRole("heading", { level: 1, name: /^⟦.*⟧$/ })).toBeVisible();
  });
});
