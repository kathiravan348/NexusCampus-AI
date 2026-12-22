import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { Link } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { CertificationsSection } from "./CertificationsSection";
import { ResidencyTab } from "./ResidencyTab";
import { useTenantFormat } from "./shared";
import { StatusSection } from "./StatusSection";
import { SubProcessorsSection } from "./SubProcessorsSection";

/**
 * M82 Trust centre in the app (NEX-675): the public content plus, with `m82.residency.read`, the viewer's own residency
 * report (D240). Nothing can be edited here: the content is platform-wide (D250). L0: the route guard handles offline.
 */
export function TrustPage() {
  const t = useText();
  const { locale } = useRuntime();
  const format = useTenantFormat();
  const { scope } = useServices();
  const me = useMe();
  const [tab, setTab] = useState("status");

  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  if (!permissions.includes("m82.trust.read")) return <Forbidden />;
  const items = [
    { value: "status", label: t("m82.tab.status"), content: <StatusSection format={format} /> },
    {
      value: "certifications",
      label: t("m82.tab.certifications"),
      content: <CertificationsSection format={format} />,
    },
    {
      value: "subProcessors",
      label: t("m82.tab.subProcessors"),
      content: <SubProcessorsSection format={format} />,
    },
    ...(permissions.includes("m82.residency.read")
      ? [{ value: "residency", label: t("m82.tab.residency"), content: <ResidencyTab /> }]
      : []),
  ];

  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m82.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m82.page.intro")}</p>
        <Link
          to="/trust"
          className="inline-flex min-h-11 items-center rounded-xs font-medium text-brand-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
          {t("m82.page.openPublic")}
        </Link>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m82.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : "status"}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

export default TrustPage;
