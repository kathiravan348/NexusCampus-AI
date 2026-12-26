import { canTotal, type Dataset, type ReportDefinition } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useChangeReport, useCreateReport, useDeleteReport, useMe } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { toForm, toInput, type FieldUse, type ReportForm } from "./reportForm";
import { useFieldLabel, useSourceName } from "./shared";
import { ShareReport } from "./ShareReport";

const USE_KEY = {
  show: "m74.use.show",
  sum: "m74.use.sum",
  avg: "m74.use.avg",
  min: "m74.use.min",
  max: "m74.use.max",
  count: "m74.use.count",
} as const satisfies Readonly<Record<FieldUse, MessageKey>>;
const USES = Object.keys(USE_KEY) as readonly FieldUse[];

const empty = (dataset: Dataset | undefined): ReportForm => ({
  name: "",
  datasetCode: dataset?.code ?? "",
  uses: {},
  from: "",
  to: "",
  sort: "",
});

export function useMayManageReports(): boolean {
  return useMe().data?.permissions.includes("m74.reports.manage") ?? false;
}

/** Makes a new private report from data the viewer may read (D265). */
export function NewReport({ datasets }: { readonly datasets: readonly Dataset[] }) {
  const t = useText();
  const action = useOnlineAction();
  const create = useCreateReport();
  const sourceName = useSourceName();
  const [form, setForm] = useState(() => empty(datasets[0]));
  const dataset = datasets.find((row) => row.code === form.datasetCode);
  const input = dataset ? toInput(form, dataset) : null;
  if (!useMayManageReports() || datasets.length === 0) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m74.edit.new")}
        confirmLabel={t("m74.edit.save")}
        title={t("m74.edit.new")}
        description={t("m74.edit.newBody")}
        ready={input !== null}
        onOpen={() => setForm(empty(datasets[0]))}
        onConfirm={async () =>
          input !== null && action.run(() => create.mutateAsync(input), "m74.edit.saved")
        }
      >
        <div className="max-h-96 space-y-3 overflow-y-auto p-1">
          <Select
            label={t("m74.edit.source")}
            options={datasets.map((row) => ({ value: row.code, label: sourceName(row) }))}
            value={form.datasetCode}
            onChange={(event) =>
              setForm({
                ...empty(datasets.find((row) => row.code === event.target.value)),
                name: form.name,
              })
            }
          />
          {dataset && <Fields dataset={dataset} form={form} onChange={setForm} />}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** Changes or deletes the viewer's own report. */
export function OwnReportActions({
  report,
  dataset,
}: {
  readonly report: ReportDefinition;
  readonly dataset: Dataset;
}) {
  const t = useText();
  const action = useOnlineAction();
  const change = useChangeReport();
  const remove = useDeleteReport();
  const start = toForm(report, dataset);
  const [form, setForm] = useState(() => start ?? empty(dataset));
  const input = toInput(form, dataset);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {start !== null && (
          <ConfirmButton
            action={action}
            label={t("m74.edit.change")}
            confirmLabel={t("m74.edit.save")}
            title={t("m74.edit.changeTitle")}
            description={t(
              report.visibility === "shared" ? "m74.edit.changeShared" : "m74.edit.changeBody",
            )}
            ready={input !== null}
            onOpen={() => setForm(start)}
            onConfirm={async () =>
              input !== null &&
              action.run(() => change.mutateAsync({ id: report.id, input }), "m74.edit.saved")
            }
          >
            <div className="max-h-96 space-y-3 overflow-y-auto p-1">
              <Fields dataset={dataset} form={form} onChange={setForm} />
            </div>
          </ConfirmButton>
        )}
        <ConfirmButton
          action={action}
          label={t("m74.edit.delete")}
          title={t("m74.edit.deleteTitle")}
          description={t("m74.edit.deleteBody")}
          danger
          onConfirm={() => action.run(() => remove.mutateAsync(report.id), "m74.edit.deleted")}
        />
      </div>
      {start === null && (
        <p className="text-body-sm text-text-secondary">{t("m74.edit.tooComplex")}</p>
      )}
      <ActionResult action={action} />
      <ShareReport report={report} />
    </div>
  );
}

function Fields({
  dataset,
  form,
  onChange,
}: {
  readonly dataset: Dataset;
  readonly form: ReportForm;
  readonly onChange: (form: ReportForm) => void;
}) {
  const t = useText();
  const label = useFieldLabel();
  const used = dataset.fields.filter(({ key }) => form.uses[key] !== undefined);
  const shown = used.filter(({ key }) => form.uses[key] === "show");
  const tooMany = used.length > shown.length && shown.length > 3;
  const setUse = (key: string, value: string) => {
    const use = USES.find((item) => item === value);
    const uses = use
      ? { ...form.uses, [key]: use }
      : Object.fromEntries(Object.entries(form.uses).filter(([other]) => other !== key));
    onChange({ ...form, uses });
  };
  return (
    <>
      <Input
        label={t("m74.draft.name")}
        className="min-h-11"
        maxLength={200}
        value={form.name}
        onChange={(event) => onChange({ ...form, name: event.target.value })}
      />
      <fieldset className="space-y-3">
        <legend className="font-semibold">{t("m74.edit.fields")}</legend>
        <p className="text-body-sm text-text-secondary">{t("m74.edit.fieldsHint")}</p>
        {dataset.fields.map(({ key, type }) => (
          <Select
            key={key}
            label={label(key)}
            options={[
              { value: "", label: t("m74.use.none") },
              ...USES.filter((use) => use === "show" || canTotal(type, use)).map((use) => ({
                value: use,
                label: t(USE_KEY[use]),
              })),
            ]}
            value={form.uses[key] ?? ""}
            onChange={(event) => setUse(key, event.target.value)}
          />
        ))}
        {tooMany && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t("m74.edit.tooMany")}
          </p>
        )}
      </fieldset>
      {dataset.fields.some((field) => field.type === "date") && (
        <>
          <Input
            type="date"
            label={t("m74.edit.from")}
            className="min-h-11"
            value={form.from}
            onChange={(event) => onChange({ ...form, from: event.target.value })}
          />
          <Input
            type="date"
            label={t("m74.edit.to")}
            className="min-h-11"
            value={form.to}
            onChange={(event) => onChange({ ...form, to: event.target.value })}
            {...(form.from !== "" && form.to !== "" && form.to < form.from
              ? { error: t("m74.edit.order") }
              : {})}
          />
        </>
      )}
      <Select
        label={t("m74.edit.sort")}
        options={[
          { value: "", label: t("m74.edit.noSort") },
          ...used.flatMap(({ key }) => [
            { value: `${key}:asc`, label: t("m74.sort.asc", { field: label(key) }) },
            { value: `${key}:desc`, label: t("m74.sort.desc", { field: label(key) }) },
          ]),
        ]}
        value={used.some(({ key }) => form.sort.startsWith(`${key}:`)) ? form.sort : ""}
        onChange={(event) => onChange({ ...form, sort: event.target.value })}
      />
    </>
  );
}
