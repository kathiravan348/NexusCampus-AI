import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { InternshipsTab } from "./InternshipsTab";
import { LogbookTab } from "./LogbookTab";
import { ReviewsTab } from "./ReviewsTab";
import { SummariesTab } from "./SummariesTab";

/**
 * M68 Internships & apprenticeships (NEX-531): read-only screens (D192 rules 7 and 8, D197).
 * Only the selected tab mounts so logbook weeks, employer reviews and AI summaries load only
 * when opened. Every AI summary is labelled "AI suggestion — a person decides".
 */
export function InternshipsPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("internships");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  if (!permissions.includes("m68.internship.read")) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");

  const items = [
    {
      value: "internships",
      label: t("m68.tab.internships"),
      content: <InternshipsTab />,
    },
    {
      value: "logbook",
      label: t("m68.tab.logbook"),
      content: <LogbookTab />,
    },
    {
      value: "reviews",
      label: t("m68.tab.reviews"),
      content: <ReviewsTab />,
    },
    {
      value: "summaries",
      label: t("m68.tab.summaries"),
      content: <SummariesTab />,
    },
  ];

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m68.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m68.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m68.page.intro")}</p>
      </header>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m68.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default InternshipsPage;
