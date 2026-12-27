import {
  PreOrderStatusSchema,
  type DailyMenu,
  type MenuItem,
  type PreOrder,
  type PreOrderStatus,
} from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useDailyMenus, useMenuItems, usePreOrders } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./MenusTab";
import { CancelPreOrderButton, PreOrderDialog } from "./PreOrderDialog";

const STATUS_TONE: Readonly<Record<PreOrderStatus, "info" | "success" | "neutral" | "danger">> = {
  placed: "info",
  collected: "success",
  cancelled: "neutral",
  refused_allergy: "danger",
};

/** Meal pre-orders list (M54, `m54.preorder.create` or `m54.menu.manage`). Never names a learner's allergen. */
export function PreOrdersTab() {
  const t = useText();
  const [status, setStatus] = useState<PreOrderStatus | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const ordersFilter = status === "" ? {} : { status };
  const paging = usePageState(JSON.stringify(ordersFilter));
  const orders = usePreOrders({ ...ordersFilter, ...pageOf(paging) });
  const menus = useDailyMenus();
  const menuItems = useMenuItems();

  const menuById = useMemo(() => {
    const map = new Map<string, DailyMenu>();
    for (const menu of menus.data?.items ?? []) {
      map.set(menu.id, menu);
    }
    return map;
  }, [menus.data]);

  const itemById = useMemo(() => {
    const map = new Map<string, MenuItem>();
    for (const item of menuItems.data?.items ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [menuItems.data]);

  const itemNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of menuItems.data?.items ?? []) {
      map.set(item.id, item.name);
    }
    return map;
  }, [menuItems.data]);

  const learnerIds = useMemo(
    () => [...new Set((orders.data?.items ?? []).map((order) => order.learnerId))],
    [orders.data],
  );

  const options = [
    { value: "", label: t("m54.filter.allStatuses") },
    ...PreOrderStatusSchema.options.map((value) => ({
      value,
      label: t(`m54.preorder.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m54.tab.preOrders")}</h2>
        <PreOrderDialog
          learnerIds={learnerIds}
          menus={menus.data?.items ?? []}
          itemById={itemById}
          onNotice={setNotice}
        />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m54.filter.status")}
          options={options}
          value={status}
          onChange={(event) => setStatus(event.target.value as PreOrderStatus | "")}
        />
      </div>
      {!orders.data ? (
        <TimeQueryState query={orders} />
      ) : orders.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m54.tab.preOrders")} className="grid gap-2 sm:grid-cols-2">
          {orders.data.items.map((order) => (
            <PreOrderRow
              key={order.id}
              order={order}
              menu={menuById.get(order.dailyMenuId) ?? null}
              itemNameById={itemNameById}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={orders.data} loading={orders.isPlaceholderData} />
    </section>
  );
}

function PreOrderRow({
  order,
  menu,
  itemNameById,
  onNotice,
}: {
  readonly order: PreOrder;
  readonly menu: DailyMenu | null;
  readonly itemNameById: ReadonlyMap<string, string>;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learner = usePatientName("learner", order.learnerId);
  const itemNames = order.itemIds
    .map((id) => itemNameById.get(id) ?? t("m54.preorder.unknownItem"))
    .join(", ");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{learner}</h3>
        <Badge tone={STATUS_TONE[order.status]}>
          {t(`m54.preorder.status.${camel(order.status)}`)}
        </Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {menu !== null
          ? t("m54.preorder.menu", {
              date: formatDate(menu.date, { locale: safeLocale, timeZone }),
              service: t(`m54.service.${camel(menu.service)}`),
            })
          : t("m54.preorder.menuUnavailable")}
      </p>
      <p className="text-body-sm text-text-primary">
        {t("m54.preorder.items", { items: itemNames })}
      </p>
      {order.status === "refused_allergy" && (
        <p className="text-body-sm font-medium text-text-primary">
          {t("m54.preorder.refusedAllergyNote")}
        </p>
      )}
      <div className="pt-1">
        <CancelPreOrderButton order={order} onNotice={onNotice} />
      </div>
    </li>
  );
}
