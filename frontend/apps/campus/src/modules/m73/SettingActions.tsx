import {
  GROUP_SETTING_VALUES,
  isEditableSetting,
  type EditableSettingKey,
  type InheritedSetting,
  type SettingLock,
  type SettingOverride,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useChangeGroupSetting,
  useRemoveSettingOverride,
  useSetSettingOverride,
  useTenant,
} from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { languageName, useFormatLocale, useGroupNames } from "./shared";

/** What was typed as a value the contract accepts, or null. */
function parseValue(key: EditableSettingKey, typed: string): string | number | null {
  const text = typed.trim();
  const raw = key === "brand.primary_locale" ? text : /^\d+$/.test(text) ? Number(text) : null;
  const parsed = GROUP_SETTING_VALUES[key].safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function ValueField({
  settingKey,
  typed,
  onChange,
}: {
  readonly settingKey: EditableSettingKey;
  readonly typed: string;
  readonly onChange: (typed: string) => void;
}) {
  const t = useText();
  const { supportedLocales } = useRuntime();
  const { locale } = useFormatLocale();
  if (settingKey === "brand.primary_locale") {
    const codes = [...new Set([typed, ...supportedLocales])];
    return (
      <Select
        label={t("m73.setting.newValue")}
        options={codes.map((code) => ({ value: code, label: languageName(code, locale) }))}
        value={typed}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  const max = GROUP_SETTING_VALUES[settingKey].maxValue ?? 0;
  return (
    <Input
      label={t("m73.setting.newValue")}
      inputMode="numeric"
      className="min-h-11"
      value={typed}
      onChange={(event) => onChange(event.target.value)}
      {...(parseValue(settingKey, typed) === null
        ? { error: t("m73.setting.numberHint", { max: String(max) }) }
        : {})}
    />
  );
}

/** Change, lock and hand out one group setting (D260). Mounted only with `m73.settings.manage`. */
export function SettingActions({
  row,
  overrides,
}: {
  readonly row: InheritedSetting;
  readonly overrides: readonly SettingOverride[];
}) {
  const t = useText();
  const action = useOnlineAction();
  const change = useChangeGroupSetting();
  const setOwn = useSetSettingOverride();
  const removeOwn = useRemoveSettingOverride();
  const tenant = useTenant();
  const names = useGroupNames();
  const [typed, setTyped] = useState("");
  const [lock, setLock] = useState<SettingLock>(row.lock);
  const [institutionId, setInstitutionId] = useState("");

  const { key } = row;
  if (!isEditableSetting(key)) return null;
  const institutions = tenant.data?.institutions ?? [];
  const value = parseValue(key, typed);
  const start = () => {
    setTyped(String(row.value));
    setLock(row.lock);
    setInstitutionId(institutions[0]?.id ?? "");
  };
  const field = <ValueField settingKey={key} typed={typed} onChange={setTyped} />;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          action={action}
          label={t("m73.setting.change")}
          title={t("m73.setting.changeTitle")}
          description={t("m73.setting.changeBody")}
          ready={value !== null}
          onOpen={start}
          onConfirm={() =>
            action.run(
              () => change.mutateAsync({ id: row.id, input: { value: value ?? "", lock } }),
              "m73.setting.changed",
            )
          }
        >
          <div className="space-y-3">
            {field}
            {overrides.length > 0 ? (
              <p className="text-body-sm text-text-secondary">{t("m73.setting.lockHint")}</p>
            ) : (
              <Select
                label={t("m73.setting.who")}
                options={[
                  { value: "default", label: t("m73.setting.default") },
                  { value: "locked", label: t("m73.setting.locked") },
                ]}
                value={lock}
                onChange={(event) =>
                  setLock(event.target.value === "locked" ? "locked" : "default")
                }
              />
            )}
          </div>
        </ConfirmButton>
        {row.lock === "default" && institutions.length > 0 && (
          <ConfirmButton
            action={action}
            label={t("m73.setting.own")}
            title={t("m73.setting.ownTitle")}
            description={t("m73.setting.ownBody")}
            ready={value !== null}
            onOpen={start}
            onConfirm={() =>
              action.run(
                () =>
                  setOwn.mutateAsync({ id: row.id, input: { institutionId, value: value ?? "" } }),
                "m73.setting.changed",
              )
            }
          >
            <div className="space-y-3">
              <Select
                label={t("m73.catalogue.institution")}
                options={institutions.map((item) => ({ value: item.id, label: item.name }))}
                value={institutionId}
                onChange={(event) => setInstitutionId(event.target.value)}
              />
              {field}
            </div>
          </ConfirmButton>
        )}
        {overrides.map((override) => (
          <ConfirmButton
            key={override.id}
            action={action}
            label={t("m73.setting.remove", {
              institution: names.institution(override.institutionId),
            })}
            title={t("m73.setting.removeTitle")}
            description={t("m73.setting.removeBody", {
              institution: names.institution(override.institutionId),
            })}
            onConfirm={() =>
              action.run(() => removeOwn.mutateAsync(override.id), "m73.setting.removed")
            }
          />
        ))}
      </div>
      <ActionResult action={action} />
    </div>
  );
}
