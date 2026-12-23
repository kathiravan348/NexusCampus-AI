import type { InheritedSetting } from "@nexus/contracts";
import { formatDate, formatNumber, useText } from "@nexus/i18n";
import { useGroupSettings, useSettingOverrides } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { SettingActions } from "./SettingActions";
import { card, languageName, MoreRows, useFormatLocale, useGroupNames } from "./shared";

/** Plain names for the settings we know; any other setting shows its key. */
const NAME_KEY = {
  "attendance.late_after_minutes": "m73.setting.lateAfterMinutes",
  "fees.reminder_days": "m73.setting.feeReminderDays",
  "brand.primary_locale": "m73.setting.primaryLocale",
} as const;
const LANGUAGE_KEY = "brand.primary_locale";

const isKnown = (key: string): key is keyof typeof NAME_KEY => Object.hasOwn(NAME_KEY, key);

/** Values the group sets for all its institutions, and where an institution chose its own. */
export function SettingsTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const { locale, timeZone } = useFormatLocale();
  const names = useGroupNames();
  const settings = useGroupSettings();
  const overrides = useSettingOverrides();
  const rows = settings.data?.items;

  const value = (key: string, raw: InheritedSetting["value"]) => {
    if (typeof raw === "string") return key === LANGUAGE_KEY ? languageName(raw, locale) : raw;
    if (typeof raw === "number") return formatNumber(raw, locale);
    if (typeof raw === "boolean") return t(raw ? "m73.setting.on" : "m73.setting.off");
    return JSON.stringify(raw);
  };

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m73.tab.settings")}</h2>
      {!rows ? (
        <TimeQueryState query={settings} />
      ) : !overrides.data ? (
        <TimeQueryState query={overrides} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m73.setting.empty")} />
      ) : (
        <>
          <ul aria-label={t("m73.tab.settings")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">
                    {isKnown(row.key) ? t(NAME_KEY[row.key]) : row.key}
                  </h3>
                  <Badge tone={row.lock === "locked" ? "warning" : "neutral"}>
                    {t(row.lock === "locked" ? "m73.setting.locked" : "m73.setting.default")}
                  </Badge>
                </div>
                <p>{t("m73.setting.groupValue", { value: value(row.key, row.value) })}</p>
                <p className="text-body-sm text-text-secondary">
                  {t("m73.setting.updated", {
                    date: formatDate(row.updatedAt, { locale, timeZone }),
                  })}
                </p>
                {overrides.data.items
                  .filter((override) => override.key === row.key)
                  .map((override) => (
                    <p key={override.id}>
                      {t("m73.setting.override", {
                        institution: names.institution(override.institutionId),
                        value: value(override.key, override.value),
                      })}
                    </p>
                  ))}
                {canManage && (
                  <SettingActions
                    row={row}
                    overrides={overrides.data.items.filter((item) => item.key === row.key)}
                  />
                )}
              </li>
            ))}
          </ul>
          {settings.data && <MoreRows page={settings.data} />}
          <MoreRows page={overrides.data} />
        </>
      )}
    </section>
  );
}
