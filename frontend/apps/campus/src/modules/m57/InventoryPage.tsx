import { getDirection, useText } from "@nexus/i18n";
import { useInventoryStores, useMe } from "@nexus/services";
import { EmptyState, Select, Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState } from "../m49/StaffPicker";
import { AssetsTab } from "./AssetsTab";
import { CountLineWrites } from "./CountLineForm";
import { CountsTab } from "./CountsTab";
import { MovementWrites } from "./MovementForm";
import { StockTab } from "./StockTab";
import { usePendingCountLines } from "./actionError";

/**
 * Inventory & assets (M57, L1 cached reads): stores, stock levels, recent movements,
 * asset register, stock counts and asset audits. Inventory managers also see asset
 * depreciation and AI reorder suggestions.
 */
export function InventoryPage() {
  const t = useText();
  const { locale } = useRuntime();
  const online = useOnline();
  const me = useMe();
  const stores = useInventoryStores();
  const [tab, setTab] = useState("stock");
  const [storeId, setStoreId] = useState<string | null>(null);

  const viewer = readFailed(me) ? undefined : me.data;
  const permissions = viewer?.permissions ?? [];
  const canManage = permissions.includes("m57.inventory.manage");
  const canCount = canManage || permissions.includes("m57.stockcount.record");
  const canReadStaff = permissions.includes("m47.staff.read");
  const pendingCountLines = usePendingCountLines(canCount);

  if (!viewer) return <TimeQueryState query={me} />;

  const viewerStaffIds = new Set(
    viewer.roleProfiles
      .filter((profile) => profile.kind === "staff" && profile.personId === viewer.person.id)
      .map((profile) => profile.id),
  );
  const storeItems = readFailed(stores) ? [] : (stores.data?.items ?? []);
  const storesById = new Map(storeItems.map((store) => [store.id, store]));
  const activeStoreId = storeId !== null && storesById.has(storeId) ? storeId : null;

  const content = (
    <div className="min-w-0 space-y-4">
      <header className="min-w-0 space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m57.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m57.page.intro")}</p>
      </header>
      <ModuleFigures moduleId="M57" />
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m57.offline.note")}
        </p>
      )}
      {!stores.data || readFailed(stores) ? (
        <TimeQueryState query={stores} />
      ) : storeItems.length === 0 ? (
        <EmptyState title={t("m57.store.empty")} />
      ) : (
        <Select
          label={t("m57.store.label")}
          value={activeStoreId ?? ""}
          onChange={(event) => setStoreId(event.target.value || null)}
          options={[
            { value: "", label: t("m57.store.all") },
            ...storeItems.map((store) => ({ value: store.id, label: store.name })),
          ]}
          className="min-h-11"
          containerClassName="max-w-sm"
        />
      )}
      <Tabs
        ariaLabel={t("m57.page.tabs")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11"
        dir={getDirection(locale)}
        value={tab}
        onValueChange={setTab}
        items={[
          {
            value: "stock",
            label: t("m57.tab.stock"),
            content: (
              <StockTab
                storeId={activeStoreId}
                canManage={canManage}
                canReadStaff={canReadStaff}
                storesById={storesById}
              />
            ),
          },
          {
            value: "assets",
            label: t("m57.tab.assets"),
            content: <AssetsTab canManage={canManage} canReadStaff={canReadStaff} />,
          },
          {
            value: "counts",
            label: t("m57.tab.counts"),
            content: (
              <CountsTab
                storeId={activeStoreId}
                storesById={storesById}
                canManage={canManage}
                canCount={canCount}
                viewerStaffIds={viewerStaffIds}
                pending={pendingCountLines}
              />
            ),
          },
        ]}
      />
    </div>
  );

  // Keep authorized replay senders mounted when the user closes a form or switches tabs.
  const counts = canCount ? <CountLineWrites>{content}</CountLineWrites> : content;
  return canManage ? <MovementWrites>{counts}</MovementWrites> : counts;
}

export default InventoryPage;
