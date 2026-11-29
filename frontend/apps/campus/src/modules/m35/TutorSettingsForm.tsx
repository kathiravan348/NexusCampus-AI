import {
  TutorAudienceSchema,
  TutorModeSchema,
  TutorSettingsInputSchema,
  type TutorSettingsInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useContentItems,
  useSaveTutorSettings,
  useTutorSettings,
} from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useId, useState, useSyncExternalStore } from "react";
import { LoadState, readFailed } from "./MasteryList";

const defaults: TutorSettingsInput = {
  enabled: false,
  mode: "hints_only",
  audience: "children",
  sourceContentIds: [],
  dailyMessageLimit: 20,
  transcriptsVisibleToStaff: false,
};

function subscribeOnline(refresh: () => void) {
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  return () => {
    window.removeEventListener("online", refresh);
    window.removeEventListener("offline", refresh);
  };
}

function SettingsEditor({
  spaceId,
  initial,
  sources,
}: {
  spaceId: string;
  initial: TutorSettingsInput;
  sources: { id: string; title: string }[];
}) {
  const t = useText();
  const prefix = useId();
  const [form, setForm] = useState<TutorSettingsInput>(() => ({
    enabled: initial.enabled,
    mode: initial.mode,
    audience: initial.audience,
    sourceContentIds: initial.sourceContentIds,
    dailyMessageLimit: initial.dailyMessageLimit,
    transcriptsVisibleToStaff: initial.transcriptsVisibleToStaff,
  }));
  const [errors, setErrors] = useState<string[]>([]);
  const save = useSaveTutorSettings();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  function change<K extends keyof TutorSettingsInput>(field: K, value: TutorSettingsInput[K]) {
    setForm((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => previous.filter((name) => name !== field));
    save.reset();
  }
  function fieldProps(field: keyof TutorSettingsInput) {
    return errors.includes(field)
      ? { "aria-invalid": true as const, "aria-describedby": prefix + field }
      : {};
  }
  function fieldError(field: keyof TutorSettingsInput) {
    return (
      errors.includes(field) && (
        <p role="alert" id={prefix + field}>
          {t("m35.settings.invalid")}
        </p>
      )
    );
  }
  const missingIds = form.sourceContentIds.filter((id) => !sources.some((s) => s.id === id));
  const conflict = save.error instanceof ApiRequestError && save.error.status === 409;
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!online || save.isPending) return;
        const result = TutorSettingsInputSchema.safeParse(form);
        if (!result.success) {
          setErrors(result.error.issues.map((issue) => String(issue.path[0])));
          return;
        }
        setErrors([]);
        save.mutate(
          { courseSpaceId: spaceId, input: result.data },
          {
            onError: (error) => {
              if (error instanceof ApiRequestError && error.status === 422) {
                setErrors(
                  (error.error.details ?? []).map(
                    (detail) => (detail.path ?? "").split(".")[0] ?? "",
                  ),
                );
              }
            },
          },
        );
      }}
    >
      <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.enabled}
            {...fieldProps("enabled")}
            onChange={(e) => change("enabled", e.target.checked)}
          />
          {t("m35.settings.enabled")}
        </label>
        {fieldError("enabled")}
        <Select
          label={t("m35.settings.mode")}
          value={form.mode}
          {...fieldProps("mode")}
          onChange={(e) => change("mode", TutorModeSchema.parse(e.target.value))}
          options={TutorModeSchema.options.map((value) => ({
            value,
            label: t(value === "hints_only" ? "m35.mode.hintsOnly" : `m35.mode.${value}`),
          }))}
        />
        {fieldError("mode")}
        <Select
          label={t("m35.settings.audience")}
          value={form.audience}
          {...fieldProps("audience")}
          onChange={(e) => change("audience", TutorAudienceSchema.parse(e.target.value))}
          options={TutorAudienceSchema.options.map((value) => ({
            value,
            label: t(`m35.audience.${value}`),
          }))}
        />
        {fieldError("audience")}
        <fieldset {...fieldProps("sourceContentIds")} className="space-y-2">
          <legend className="font-medium">{t("m35.settings.sources")}</legend>
          {!sources.length && <p>{t("m35.settings.noSources")}</p>}
          {sources.map((item) => (
            <label key={item.id} className="flex items-center gap-2 break-words">
              <input
                type="checkbox"
                checked={form.sourceContentIds.includes(item.id)}
                onChange={(e) =>
                  change(
                    "sourceContentIds",
                    e.target.checked
                      ? [...form.sourceContentIds, item.id]
                      : form.sourceContentIds.filter((id) => id !== item.id),
                  )
                }
              />
              {item.title}
            </label>
          ))}
          {missingIds.length > 0 && (
            <Button
              type="button"
              onClick={() =>
                change(
                  "sourceContentIds",
                  form.sourceContentIds.filter((id) => !missingIds.includes(id)),
                )
              }
            >
              {t("m35.settings.removeUnavailable")}
            </Button>
          )}
          {fieldError("sourceContentIds")}
        </fieldset>
        <label className="block">
          {t("m35.settings.limit")}
          <input
            type="number"
            min={1}
            max={200}
            step={1}
            {...fieldProps("dailyMessageLimit")}
            value={Number.isNaN(form.dailyMessageLimit) ? "" : form.dailyMessageLimit}
            className="mt-1 block w-full rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary"
            onChange={(e) => change("dailyMessageLimit", e.target.valueAsNumber)}
          />
        </label>
        {fieldError("dailyMessageLimit")}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={form.transcriptsVisibleToStaff}
            {...fieldProps("transcriptsVisibleToStaff")}
            onChange={(e) => change("transcriptsVisibleToStaff", e.target.checked)}
          />
          {t("m35.settings.visibility")}
        </label>
        {fieldError("transcriptsVisibleToStaff")}
        <Button type="submit" disabled={!online || save.isPending}>
          {t("common.save")}
        </Button>
      </fieldset>
      {!online && <p role="status">{t("m35.settings.offline")}</p>}
      {save.isSuccess && <p role="status">{t("m35.settings.saved")}</p>}
      {save.isError && !errors.length && (
        <p role="alert">{t(conflict ? "m35.settings.conflict" : "common.error")}</p>
      )}
    </form>
  );
}

export function TutorSettingsForm({ spaceId }: { spaceId: string }) {
  const query = useTutorSettings(spaceId);
  const content = useContentItems();
  const t = useText();
  const absent = query.error instanceof ApiRequestError && query.error.status === 404;
  if (readFailed(query) && !absent) return <LoadState retry={query.refetch} />;
  if (readFailed(content)) return <LoadState retry={content.refetch} />;
  if ((!query.data && !absent) || !content.data) return <LoadState />;
  return (
    <div className="space-y-3">
      {absent && <p>{t("m35.settings.empty")}</p>}
      <SettingsEditor
        key={spaceId}
        spaceId={spaceId}
        initial={query.data ?? defaults}
        sources={content.data.items.filter((item) => item.status === "published")}
      />
    </div>
  );
}
