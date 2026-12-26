import { getDirection, useText } from "@nexus/i18n";
import { useMe, useServices } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { LearnerNamesProvider } from "../m61/usePatientName";
import { ForecastsTab } from "./ForecastsTab";
import { MealPlansTab } from "./MealPlansTab";
import { MenusTab } from "./MenusTab";
import { PreOrdersTab } from "./PreOrdersTab";
import { SalesTab } from "./SalesTab";

/**
 * M54 Canteen & meal plans (NEX-523): read-only screens (D192 rules 1–3, D197).
 * Only the selected tab mounts so meal plans, pre-orders, sales and forecasts load only when opened.
 * Writes and the offline till come with NEX-576 / NEX-577.
 */
export function CanteenPage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("menus");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m54.menu.read");
  const canPreorder = permissions.includes("m54.preorder.create");
  const canManage = permissions.includes("m54.menu.manage");
  if (!canRead) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");
  const items = [
    {
      value: "menus",
      label: t("m54.tab.menus"),
      content: <MenusTab canManage={canManage} />,
    },
  ];
  if (canPreorder || canManage) {
    items.push(
      { value: "meal-plans", label: t("m54.tab.mealPlans"), content: <MealPlansTab /> },
      { value: "pre-orders", label: t("m54.tab.preOrders"), content: <PreOrdersTab /> },
    );
  }
  if (canManage) {
    items.push(
      { value: "sales", label: t("m54.tab.sales"), content: <SalesTab /> },
      { value: "forecasts", label: t("m54.tab.forecasts"), content: <ForecastsTab /> },
    );
  }

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m54.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m54.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m54.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M54" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m54.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default CanteenPage;
