import { getDirection, useText } from "@nexus/i18n";
import { useMe, useStoreProducts } from "@nexus/services";
import { Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { AffiliateList } from "./AffiliateList";
import { CouponList } from "./CouponList";
import { OrderList } from "./OrderList";
import { ProductList } from "./ProductList";
import { SubscriptionList } from "./SubscriptionList";

/** Online academy store (M43, L2 reads): products, coupons, orders, subscriptions and affiliates. */
export function StorePage() {
  const t = useText();
  const { locale } = useRuntime();
  const me = useMe();
  const products = useStoreProducts();
  const [tab, setTab] = useState("products");

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  const permissions = me.data.permissions;
  const orders = permissions.includes("m43.order.read");
  const manager = permissions.includes("m43.store.manage");

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m43.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m43.page.intro")}</p>
        <LastSynced updatedAt={products.dataUpdatedAt} />
      </header>
      <Tabs
        ariaLabel={t("m43.nav.title")}
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          { value: "products", label: t("m43.tabs.products"), content: <ProductList /> },
          { value: "coupons", label: t("m43.tabs.coupons"), content: <CouponList /> },
          ...(orders
            ? [
                { value: "orders", label: t("m43.tabs.orders"), content: <OrderList /> },
                {
                  value: "subscriptions",
                  label: t("m43.tabs.subscriptions"),
                  content: <SubscriptionList />,
                },
              ]
            : []),
          ...(manager
            ? [{ value: "affiliates", label: t("m43.tabs.affiliates"), content: <AffiliateList /> }]
            : []),
        ]}
      />
    </div>
  );
}

export default StorePage;
