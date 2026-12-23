import type { EsgActivity, EsgUnit } from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useTenant } from "@nexus/services";
import { useRuntime } from "../../app/TenantRuntime";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-4";

/** Times and numbers as the institution writes them; `Intl` does not know the pseudo-locale. */
export function useFormats() {
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return {
    time: (value: string) => formatDateTime(value, { locale: safe, timeZone }),
    date: (value: string) => formatDate(value, { locale: safe }),
    number: (value: number) => formatNumber(value, safe),
    /** Factors can be far below 0.001, which the usual rounding would hide. */
    exact: (value: number) => formatNumber(value, safe, { maximumFractionDigits: 6 }),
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
      {t("m81.list.truncated", { shown: number(page.items.length), total: number(page.total) })}
    </p>
  );
}

export const ACTIVITY_KEY = {
  electricity: "m81.activity.electricity",
  gas: "m81.activity.gas",
  diesel: "m81.activity.diesel",
  solar_generated: "m81.activity.solar",
  mains: "m81.activity.mains",
  borewell: "m81.activity.borewell",
  rainwater: "m81.activity.rainwater",
  landfill: "m81.activity.landfill",
  recycled: "m81.activity.recycled",
  composted: "m81.activity.composted",
  hazardous: "m81.activity.hazardous",
  bus: "m81.activity.bus",
  car: "m81.activity.car",
  two_wheeler: "m81.activity.twoWheeler",
  rail: "m81.activity.rail",
  air: "m81.activity.air",
  walk_cycle: "m81.activity.walkCycle",
} as const satisfies Readonly<Record<EsgActivity, MessageKey>>;

export const UNIT_KEY = {
  kwh: "m81.unit.kwh",
  litres: "m81.unit.litres",
  kg: "m81.unit.kg",
  km: "m81.unit.km",
} as const satisfies Readonly<Record<EsgUnit, MessageKey>>;

/** The name of an institution; a report without one covers all of them. */
export function useInstitutionName() {
  const t = useText();
  const tenant = useTenant();
  return (institutionId: string | null) =>
    institutionId === null
      ? t("m81.institution.all")
      : (tenant.data?.institutions.find((item) => item.id === institutionId)?.name ??
        t("m81.institution.unknown"));
}
