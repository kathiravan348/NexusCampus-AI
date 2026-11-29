import { LiveSessionInputSchema, type LiveSessionInput } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { ApiRequestError, useScheduleLiveSession } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import type { Space } from "./LiveSessionList";

const inputClass =
  "mt-1 block w-full min-w-0 rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary";

function localToUtc(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : "";
}

export function ScheduleSessionForm({
  spaces,
  initialSpaceId,
  admin,
  staffId,
  onCancel,
  onSaved,
}: {
  spaces: readonly Space[];
  initialSpaceId: string;
  admin: boolean;
  staffId: string;
  onCancel: () => void;
  onSaved: (spaceId: string | null) => void;
}) {
  const t = useText();
  const online = useOnline();
  const prefix = useId();
  const save = useScheduleLiveSession();
  const [form, setForm] = useState({
    title: "",
    courseSpaceId: spaces.some((s) => s.id === initialSpaceId)
      ? initialSpaceId
      : admin
        ? ""
        : (spaces[0]?.id ?? ""),
    scheduledStart: "",
    scheduledEnd: "",
    recordingEnabled: false,
    attendanceFromJoins: false,
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [endOrder, setEndOrder] = useState(false);
  function change<K extends keyof typeof form>(field: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) =>
      prev.filter(
        (key) =>
          key !== field && !(endOrder && field === "scheduledStart" && key === "scheduledEnd"),
      ),
    );
    if (field === "scheduledStart" || field === "scheduledEnd") setEndOrder(false);
    save.reset();
  }
  function attributes(field: keyof LiveSessionInput) {
    return errors.includes(field)
      ? { "aria-invalid": true as const, "aria-describedby": prefix + field }
      : {};
  }
  function errorFor(field: keyof LiveSessionInput) {
    return (
      errors.includes(field) && (
        <p role="alert" id={prefix + field}>
          {t(
            field === "scheduledEnd" && endOrder
              ? "m36.schedule.endAfter"
              : field === "hostStaffProfileIds"
                ? "m36.schedule.staffError"
                : "m36.schedule.invalid",
          )}
        </p>
      )
    );
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!online || save.isPending) return;
    const scheduledStart = localToUtc(form.scheduledStart);
    const scheduledEnd = localToUtc(form.scheduledEnd);
    const result = LiveSessionInputSchema.safeParse({
      ...form,
      scheduledStart,
      scheduledEnd,
      courseSpaceId: form.courseSpaceId || null,
      hostStaffProfileIds: [staffId],
    });
    setEndOrder(Boolean(scheduledStart && scheduledEnd && scheduledEnd <= scheduledStart));
    if (!result.success) {
      setErrors(result.error.issues.map((issue) => String(issue.path[0])));
      return;
    }
    setErrors([]);
    save.mutate(
      { input: result.data },
      {
        onSuccess: (row) => onSaved(row.courseSpaceId),
        onError: (error) => {
          if (error instanceof ApiRequestError && error.status === 422) {
            setErrors(
              (error.error.details ?? []).map((detail) => detail.path?.split(".")[0] ?? ""),
            );
          }
        },
      },
    );
  }
  return (
    <form className="space-y-4" noValidate onSubmit={submit}>
      <h2 className="font-semibold">{t("m36.schedule.action")}</h2>
      <fieldset className="min-w-0 space-y-3" disabled={save.isPending}>
        <label className="block">
          {t("m36.schedule.title")}
          <input
            required
            maxLength={200}
            className={inputClass}
            value={form.title}
            {...attributes("title")}
            onChange={(e) => change("title", e.target.value)}
          />
        </label>
        {errorFor("title")}
        <Select
          label={t("m36.page.space")}
          value={form.courseSpaceId}
          {...attributes("courseSpaceId")}
          options={[
            ...(admin ? [{ value: "", label: t("m36.page.institution") }] : []),
            ...spaces.map((s) => ({ value: s.id, label: s.title })),
          ]}
          onChange={(e) => change("courseSpaceId", e.target.value)}
        />
        {errorFor("courseSpaceId")}
        <p>{t("m36.schedule.zone", { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</p>
        {(["scheduledStart", "scheduledEnd"] as const).map((field) => (
          <div key={field}>
            <label className="block">
              {t(field === "scheduledStart" ? "m36.schedule.start" : "m36.schedule.end")}
              <input
                type="datetime-local"
                required
                className={inputClass}
                value={form[field]}
                {...attributes(field)}
                onChange={(e) => change(field, e.target.value)}
              />
            </label>
            {errorFor(field)}
          </div>
        ))}
        {(["recordingEnabled", "attendanceFromJoins"] as const).map((field) => (
          <div key={field}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form[field]}
                {...attributes(field)}
                onChange={(e) => change(field, e.target.checked)}
              />
              {t(field === "recordingEnabled" ? "m36.schedule.record" : "m36.schedule.attendance")}
            </label>
            {errorFor(field)}
          </div>
        ))}
        {errorFor("hostStaffProfileIds")}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={!online || save.isPending}>
            {t("m36.schedule.submit")}
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        </div>
      </fieldset>
      {!online && <p role="status">{t("m36.schedule.offline")}</p>}
      {save.isError && !errors.some((key) => key in form || key === "hostStaffProfileIds") && (
        <p role="alert">{t("common.error")}</p>
      )}
    </form>
  );
}
