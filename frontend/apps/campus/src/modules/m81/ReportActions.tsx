import { EsgReportInputSchema, type EsgCarbonReport } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useApproveEsgReport,
  useDeleteEsgReport,
  useMakeEsgReport,
  useMe,
  useTenant,
  useWithdrawEsgReport,
} from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { WriteText } from "./ReportText";
import { PeriodFields, useMayPrepare, type Period } from "./UsageActions";

const EMPTY = { institutionId: "", period: { periodStart: "", periodEnd: "" } as Period };

/** Asks for a report; the server calculates it from the entries (D278). */
export function MakeReport() {
  const t = useText();
  const action = useOnlineAction();
  const make = useMakeEsgReport();
  const institutions = useTenant().data?.institutions ?? [];
  const [form, setForm] = useState(EMPTY);
  const input = EsgReportInputSchema.safeParse({
    institutionId: form.institutionId || null,
    ...form.period,
  }).data;
  if (!useMayPrepare()) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m81.report.make")}
        title={t("m81.report.make")}
        description={t("m81.report.makeBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined && action.run(() => make.mutateAsync(input), "m81.report.made")
        }
      >
        <div className="space-y-3">
          <Select
            label={t("m81.field.institution")}
            options={[
              { value: "", label: t("m81.institution.all") },
              ...institutions.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            value={form.institutionId}
            onChange={(event) => setForm({ ...form, institutionId: event.target.value })}
          />
          <PeriodFields value={form.period} onChange={(period) => setForm({ ...form, period })} />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** Write, approve or delete a draft; withdraw an approved report. Approving has a right of its own. */
export function ReportActions({ report }: { readonly report: EsgCarbonReport }) {
  const t = useText();
  const action = useOnlineAction();
  const approve = useApproveEsgReport();
  const withdraw = useWithdrawEsgReport();
  const remove = useDeleteEsgReport();
  const mayPrepare = useMayPrepare();
  const mayApprove = useMe().data?.permissions.includes("m81.reports.approve") ?? false;
  const draft = report.status === "draft";
  if (!mayPrepare && !mayApprove) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {draft && mayPrepare && <WriteText report={report} action={action} />}
        {draft && mayApprove && (
          <ConfirmButton
            action={action}
            label={t("m81.report.approve")}
            title={t("m81.report.approveTitle")}
            description={t("m81.report.approveBody")}
            onConfirm={() => action.run(() => approve.mutateAsync(report.id), "m81.action.saved")}
          />
        )}
        {draft && mayPrepare && (
          <ConfirmButton
            action={action}
            label={t("m81.report.delete")}
            title={t("m81.report.deleteTitle")}
            description={t("m81.report.deleteBody")}
            danger
            onConfirm={() => action.run(() => remove.mutateAsync(report.id), "m81.action.saved")}
          />
        )}
        {report.status === "approved" && mayApprove && (
          <ConfirmButton
            action={action}
            label={t("m81.report.withdraw")}
            title={t("m81.report.withdrawTitle")}
            description={t("m81.report.withdrawBody")}
            danger
            onConfirm={() => action.run(() => withdraw.mutateAsync(report.id), "m81.action.saved")}
          />
        )}
      </div>
      <ActionResult action={action} />
    </div>
  );
}
