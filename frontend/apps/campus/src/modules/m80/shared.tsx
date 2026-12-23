import type { IotDevice } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useRuntime } from "../../app/TenantRuntime";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-4";

export const KIND_KEY = {
  access_reader: "m80.kind.accessReader",
  environment_sensor: "m80.kind.environmentSensor",
  occupancy_counter: "m80.kind.occupancyCounter",
  energy_meter: "m80.kind.energyMeter",
} as const satisfies Readonly<Record<IotDevice["kind"], MessageKey>>;

/** Times and numbers as the institution writes them; `Intl` does not know the pseudo-locale. */
export function useFormats() {
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return {
    time: (value: string) => formatDateTime(value, { locale: safe, timeZone }),
    number: (value: number) => formatNumber(value, safe),
  };
}

/** Says so when the list is longer than the one page that was loaded. */
export function MoreRows({
  page,
}: {
  readonly page: { readonly items: readonly unknown[]; readonly total: number };
}) {
  const t = useText();
  const { number } = useFormats();
  if (page.total <= page.items.length) return null;
  return (
    <p role="status" className="text-body-sm text-text-secondary">
      {t("m80.list.truncated", { shown: number(page.items.length), total: number(page.total) })}
    </p>
  );
}
