import {
  MealServiceSchema,
  type DailyMenu,
  type MealService,
  type MenuItem,
} from "@nexus/contracts";
import { Pager, onPage, usePageState } from "../../app/Pager";
import {
  formatDate,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useDailyMenus, useMenuItems } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { DailyMenuDialog, PublishDailyMenuButton } from "./DailyMenuDialog";
import { MenuItemDialog } from "./MenuItemDialog";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function FormStatus({
  online,
  error,
}: {
  readonly online: boolean;
  readonly error: MessageKey | null;
}) {
  const t = useText();
  return (
    <>
      {!online && <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </>
  );
}

export function DialogFooter({
  busy,
  disabled = false,
  cancelLabel,
  submitLabel,
  submitVariant = "primary",
  onCancel,
  onSubmitClick,
}: {
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly cancelLabel: string;
  readonly submitLabel: string;
  readonly submitVariant?: "primary" | "danger";
  readonly onCancel: () => void;
  readonly onSubmitClick?: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button variant="secondary" className="min-h-11" disabled={busy} onClick={onCancel}>
        {cancelLabel}
      </Button>
      <Button
        type={onSubmitClick ? "button" : "submit"}
        variant={submitVariant}
        className="min-h-11"
        disabled={disabled || busy}
        onClick={onSubmitClick}
      >
        {submitLabel}
      </Button>
    </div>
  );
}

/** Daily canteen menus grouped by date (M54, `m54.menu.read`): active items with prices, allergens and diet tags. */
export function MenusTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const [service, setService] = useState<MealService | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const menus = useDailyMenus(service === "" ? {} : { service });
  const menuItems = useMenuItems();
  const paging = usePageState(service);

  const activeItems = useMemo(
    () => (menuItems.data?.items ?? []).filter((item) => item.active),
    [menuItems.data],
  );

  const itemById = useMemo(() => {
    const map = new Map<string, MenuItem>();
    for (const item of menuItems.data?.items ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [menuItems.data]);

  const grouped = useMemo(() => {
    const visible = (menus.data?.items ?? []).filter(
      (menu) => canManage || menu.publishedAt !== null,
    );
    const byDate = new Map<string, DailyMenu[]>();
    for (const menu of visible) {
      const list = byDate.get(menu.date);
      if (list) list.push(menu);
      else byDate.set(menu.date, [menu]);
    }
    return [...byDate.entries()];
  }, [menus.data, canManage]);

  const options = [
    { value: "", label: t("m54.filter.allServices") },
    ...MealServiceSchema.options.map((value) => ({
      value,
      label: t(`m54.service.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m54.tab.menus")}</h2>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <MenuItemDialog onNotice={setNotice} />
            <DailyMenuDialog activeItems={activeItems} onNotice={setNotice} />
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>
            )}
          </div>
        )}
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
          label={t("m54.filter.service")}
          options={options}
          value={service}
          onChange={(event) => setService(event.target.value as MealService | "")}
        />
      </div>
      {!menus.data ? (
        <TimeQueryState query={menus} />
      ) : !menuItems.data ? (
        <TimeQueryState query={menuItems} />
      ) : grouped.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <div className="space-y-4">
          {onPage(grouped, paging).map(([date, dayMenus]) => (
            <section key={date} className="space-y-2">
              <h3 className="text-body font-semibold text-text-primary">
                {formatDate(date, { locale: safeLocale, timeZone })}
              </h3>
              <ul
                aria-label={formatDate(date, { locale: safeLocale, timeZone })}
                className="space-y-3"
              >
                {dayMenus.map((menu) => (
                  <DailyMenuCard
                    key={menu.id}
                    menu={menu}
                    itemById={itemById}
                    canManage={canManage}
                    onNotice={setNotice}
                  />
                ))}
              </ul>
            </section>
          ))}
          <Pager state={paging} data={{ total: grouped.length }} loading={false} />
        </div>
      )}
    </section>
  );
}

function DailyMenuCard({
  menu,
  itemById,
  canManage,
  onNotice,
}: {
  readonly menu: DailyMenu;
  readonly itemById: ReadonlyMap<string, MenuItem>;
  readonly canManage: boolean;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const activeItems = menu.itemIds
    .map((id) => itemById.get(id))
    .filter((item): item is MenuItem => item !== undefined && item.active);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-semibold text-text-primary">
            {t(`m54.service.${camel(menu.service)}`)}
          </h4>
          {menu.publishedAt === null && <Badge tone="warning">{t("m54.menu.notPublished")}</Badge>}
        </div>
        {canManage && <PublishDailyMenuButton menu={menu} onNotice={onNotice} />}
      </div>
      {activeItems.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m54.menu.noActiveItems")}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {activeItems.map((item) => (
            <li
              key={item.id}
              className="min-w-0 space-y-1 break-words rounded-md border border-border-default p-2.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium text-text-primary">{item.name}</span>
                <span className="text-body-sm font-medium text-text-primary">
                  {formatMoney(item.price, item.currency, safeLocale)}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="neutral">{t(`m54.category.${camel(item.category)}`)}</Badge>
                {item.allergenTags.length > 0 && (
                  <Badge tone="warning">
                    {t("m54.menu.containsAllergens", {
                      allergens: item.allergenTags
                        .map((tag) => t(`m54.allergen.${camel(tag)}`))
                        .join(", "),
                    })}
                  </Badge>
                )}
                {item.dietTags.map((tag) => (
                  <Badge key={tag} tone="success">
                    {t(`m54.diet.${camel(tag)}`)}
                  </Badge>
                ))}
              </div>
              {canManage && (
                <div className="pt-1">
                  <MenuItemDialog item={item} onNotice={onNotice} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
