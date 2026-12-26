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
import { OrdersTab } from "./OrdersTab";
import { ProductsTab } from "./ProductsTab";
import { RestockTab } from "./RestockTab";
import { SalesTab } from "./SalesTab";

/**
 * M55 Campus store (NEX-524): read-only screens (D192 rules 1–3, D197).
 * Only the selected tab mounts so orders, till sales and restock suggestions load only when opened.
 * Writes, online orders and the offline till come with NEX-578 / NEX-579.
 */
export function StorePage() {
  const t = useText();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const online = useOnline();
  const me = useMe();
  const [tab, setTab] = useState("products");
  if (!me.data) return <TimeQueryState query={me} />;

  const { permissions } = me.data;
  const canRead = permissions.includes("m55.store.read");
  const canOrder = permissions.includes("m55.order.create");
  const canManage = permissions.includes("m55.store.manage");
  if (!canRead) return <Forbidden />;

  const canReadLearners = permissions.includes("m13.learner.read");
  const items = [
    {
      value: "products",
      label: t("m55.tab.products"),
      content: <ProductsTab canManage={canManage} />,
    },
  ];
  if (canOrder || canManage) {
    items.push({ value: "orders", label: t("m55.tab.orders"), content: <OrdersTab /> });
  }
  if (canManage) {
    items.push(
      { value: "sales", label: t("m55.tab.sales"), content: <SalesTab /> },
      { value: "restock", label: t("m55.tab.restock"), content: <RestockTab /> },
    );
  }

  const tabs = (
    <Tabs
      key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
      ariaLabel={t("m55.nav.title")}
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
        <h1 className="text-page-title font-semibold text-text-primary">{t("m55.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m55.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M55" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m55.page.offline")}
        </p>
      )}
      {canReadLearners ? <LearnerNamesProvider>{tabs}</LearnerNamesProvider> : tabs}
    </div>
  );
}

export default StorePage;
