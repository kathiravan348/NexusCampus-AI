import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useDailyMenus, useMenuItems, usePreOrders } from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useEffect } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useLearnerPickerData } from "../m61/actionError";

/**
 * The placed pre-orders of one learner card on this campus (M54, online only). Mounted per card
 * and campus; it clears the choice when it goes away. Never shows an allergen (V-7).
 */
export function PreOrderPicker({
  holderProfileId,
  campusId,
  value,
  onChange,
}: {
  readonly holderProfileId: string;
  readonly campusId: string;
  readonly value: string;
  readonly onChange: (preOrderId: string) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const orders = usePreOrders({ status: "placed" });
  const menus = useDailyMenus();
  const menuItems = useMenuItems();
  const { roleProfileById } = useLearnerPickerData();

  const menuById = new Map(menus.data?.items.map((menu) => [menu.id, menu]));
  const nameById = new Map(menuItems.data?.items.map((item) => [item.id, item.name]));
  const options = (orders.data?.items ?? []).flatMap((order) => {
    const menu = menuById.get(order.dailyMenuId);
    if (roleProfileById.get(order.learnerId) !== holderProfileId || menu?.campusId !== campusId)
      return [];
    const date = formatDate(menu.date, { locale: safeLocale, timeZone });
    const names = order.itemIds.map((id) => nameById.get(id) ?? t("m54.preorder.unknownItem"));
    return [{ value: order.id, label: `${date} · ${names.join(", ")}` }];
  });
  const gone = value !== "" && !options.some((option) => option.value === value);

  useEffect(() => () => onChange(""), [onChange]);
  useEffect(() => {
    if (gone) onChange("");
  }, [gone, onChange]);

  if (options.length === 0) return null;
  return (
    <Select
      label={t("m54.sale.record.preOrder")}
      options={[{ value: "", label: t("m54.sale.record.preOrderNone") }, ...options]}
      value={value}
      className="min-h-11"
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
