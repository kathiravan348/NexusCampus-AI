import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { ConsentsTab } from "./ConsentsTab";
import { PaymentsTab } from "./PaymentsTab";
import { RiskDraftsTab } from "./RiskDraftsTab";
import { TripsTab } from "./TripsTab";

/**
 * M66 Trips & consent (NEX-529): read-only screens (D192 rules 1, 2, 3 and 8, D197).
 * Only the selected tab mounts so consents, payments and AI risk drafts load only when opened.
 * AI risk drafts appear only to `m66.trips.manage` holders. Writes and offline roll calls (L2)
 * come with NEX-590 / NEX-591.
 */
export function TripsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("trips");

  const staffProfileIds = useMemo(
    () =>
      new Set(
        (me.data?.roleProfiles ?? [])
          .filter((row) => row.kind === "staff" && row.status === "active")
          .map((row) => row.id),
      ),
    [me.data],
  );

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m66.trips.read");
  if (!canRead) return <Forbidden />;

  const canManage = permissions.includes("m66.trips.manage");
  const canReadLearners = permissions.includes("m13.learner.read");

  const items = [
    {
      value: "trips",
      label: t("m66.tab.trips"),
      content: <TripsTab canManage={canManage} staffProfileIds={staffProfileIds} />,
    },
    {
      value: "consents",
      label: t("m66.tab.consents"),
      content: <ConsentsTab />,
    },
    {
      value: "payments",
      label: t("m66.tab.payments"),
      content: <PaymentsTab />,
    },
    ...(canManage
      ? [
          {
            value: "risk-drafts",
            label: t("m66.tab.riskDrafts"),
            content: <RiskDraftsTab />,
          },
        ]
      : []),
  ];

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m66.nav.title")}
      className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
      dir={getDirection(locale)}
      value={items.some((item) => item.value === tab) ? tab : items[0]?.value}
      onValueChange={setTab}
      items={items}
    />
  );

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m66.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m66.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M66" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m66.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default TripsPage;
