import {
  ReportScheduleInputSchema,
  type ReportAudience,
  type ReportDefinition,
  type ReportSchedule,
  type ReportScheduleInput,
} from "@nexus/contracts";
import { formatNumber, useText } from "@nexus/i18n";
import {
  useChangeReportSchedule,
  useCreateReportSchedule,
  useDeleteReportSchedule,
  useReportAudience,
  useReportDefinitions,
} from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { Choices } from "./ShareReport";
import { useFormatLocale, weekdayName } from "./shared";

const FREQUENCY = {
  daily: "m74.schedule.everyDay",
  weekly: "m74.schedule.everyWeek",
  monthly: "m74.schedule.everyMonth",
} as const;
const FORMATS = ["csv", "xlsx", "pdf"] as const;

/** Makes a schedule for a report the viewer may open. Mounted only with `m74.schedules.manage`. */
export function NewSchedule() {
  const t = useText();
  const { timeZone } = useRuntime();
  const action = useOnlineAction();
  const create = useCreateReportSchedule();
  const reports = useReportDefinitions().data?.items ?? [];
  const audience = useReportAudience().data;
  const empty = (): ReportScheduleInput => ({
    reportId: reports[0]?.id ?? "",
    frequency: "weekly",
    weekday: 1,
    dayOfMonth: null,
    timeOfDay: "09:00",
    timeZone,
    recipientStaffProfileIds: [],
    format: "xlsx",
  });
  const [form, setForm] = useState(empty);
  const input = ReportScheduleInputSchema.safeParse(form).data;
  if (reports.length === 0 || !audience) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m74.schedule.new")}
        confirmLabel={t("m74.edit.save")}
        title={t("m74.schedule.new")}
        description={t("m74.schedule.formBody")}
        ready={input !== undefined}
        onOpen={() => setForm(empty())}
        onConfirm={async () =>
          input !== undefined && action.run(() => create.mutateAsync(input), "m74.edit.saved")
        }
      >
        <Fields form={form} onChange={setForm} reports={reports} audience={audience} choose />
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** Changes or deletes one schedule; its report stays the same. */
export function ScheduleActions({ row }: { readonly row: ReportSchedule }) {
  const t = useText();
  const action = useOnlineAction();
  const change = useChangeReportSchedule();
  const remove = useDeleteReportSchedule();
  const reports = useReportDefinitions().data?.items ?? [];
  const audience = useReportAudience().data;
  const start: ReportScheduleInput = {
    reportId: row.reportId,
    frequency: row.frequency,
    weekday: row.weekday,
    dayOfMonth: row.dayOfMonth,
    timeOfDay: row.timeOfDay,
    timeZone: row.timeZone,
    // Somebody who has left is not offered, so they are not sent it any more after a change.
    recipientStaffProfileIds: row.recipientStaffProfileIds.filter((id) =>
      audience?.staff.some((person) => person.id === id),
    ),
    format: row.format,
  };
  const [form, setForm] = useState(start);
  const input = ReportScheduleInputSchema.safeParse(form).data;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {audience && (
          <ConfirmButton
            action={action}
            label={t("m74.edit.change")}
            confirmLabel={t("m74.edit.save")}
            title={t("m74.schedule.edit")}
            description={t("m74.schedule.formBody")}
            ready={input !== undefined}
            onOpen={() => setForm(start)}
            onConfirm={async () =>
              input !== undefined &&
              action.run(() => change.mutateAsync({ id: row.id, input }), "m74.edit.saved")
            }
          >
            <Fields form={form} onChange={setForm} reports={reports} audience={audience} />
          </ConfirmButton>
        )}
        <ConfirmButton
          action={action}
          label={t("m74.edit.delete")}
          title={t("m74.schedule.deleteTitle")}
          description={t("m74.schedule.deleteBody")}
          danger
          onConfirm={() => action.run(() => remove.mutateAsync(row.id), "m74.edit.deleted")}
        />
      </div>
      <ActionResult action={action} />
    </div>
  );
}

function Fields({
  form,
  onChange,
  reports,
  audience,
  choose = false,
}: {
  readonly form: ReportScheduleInput;
  readonly onChange: (form: ReportScheduleInput) => void;
  readonly reports: readonly ReportDefinition[];
  readonly audience: ReportAudience;
  /** True while the report can still be chosen. */
  readonly choose?: boolean;
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  const report = reports.find((row) => row.id === form.reportId);
  const isPrivate = report?.visibility === "private";
  const staff = isPrivate
    ? audience.staff.filter(({ id }) => id === report.ownerStaffProfileId)
    : audience.staff;
  return (
    <div className="max-h-96 space-y-3 overflow-y-auto p-1">
      {choose && (
        <Select
          label={t("m74.schedule.report")}
          options={reports.map(({ id, name }) => ({ value: id, label: name }))}
          value={form.reportId}
          onChange={(event) =>
            onChange({ ...form, reportId: event.target.value, recipientStaffProfileIds: [] })
          }
        />
      )}
      <Select
        label={t("m74.schedule.frequency")}
        options={Object.entries(FREQUENCY).map(([value, key]) => ({ value, label: t(key) }))}
        value={form.frequency}
        onChange={(event) => {
          const frequency = event.target.value as ReportScheduleInput["frequency"];
          onChange({
            ...form,
            frequency,
            weekday: frequency === "weekly" ? 1 : null,
            dayOfMonth: frequency === "monthly" ? 1 : null,
          });
        }}
      />
      {form.weekday !== null && (
        <Select
          label={t("m74.schedule.weekday")}
          options={[1, 2, 3, 4, 5, 6, 0].map((day) => ({
            value: String(day),
            label: weekdayName(day, locale),
          }))}
          value={String(form.weekday)}
          onChange={(event) => onChange({ ...form, weekday: Number(event.target.value) })}
        />
      )}
      {form.dayOfMonth !== null && (
        <Select
          label={t("m74.schedule.dayOfMonth")}
          options={Array.from({ length: 28 }, (_, index) => ({
            value: String(index + 1),
            label: formatNumber(index + 1, locale),
          }))}
          value={String(form.dayOfMonth)}
          onChange={(event) => onChange({ ...form, dayOfMonth: Number(event.target.value) })}
        />
      )}
      <Input
        type="time"
        label={t("m74.schedule.time")}
        description={t("m74.schedule.timeZone", { zone: form.timeZone })}
        className="min-h-11"
        value={form.timeOfDay}
        onChange={(event) => onChange({ ...form, timeOfDay: event.target.value })}
      />
      <Select
        label={t("m74.schedule.format")}
        options={FORMATS.map((value) => ({ value, label: value.toUpperCase() }))}
        value={form.format}
        onChange={(event) =>
          onChange({ ...form, format: event.target.value as ReportScheduleInput["format"] })
        }
      />
      {isPrivate && (
        <p className="text-body-sm text-text-secondary">{t("m74.schedule.privateReport")}</p>
      )}
      <Choices
        label={t("m74.schedule.sendTo")}
        rows={staff}
        chosen={form.recipientStaffProfileIds}
        onChange={(ids) => onChange({ ...form, recipientStaffProfileIds: [...ids] })}
      />
    </div>
  );
}
