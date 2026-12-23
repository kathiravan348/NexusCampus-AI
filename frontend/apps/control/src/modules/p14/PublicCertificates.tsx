import { Trust } from "@nexus/contracts";
import { useControlText } from "@nexus/i18n/control";
import { usePublicCertificates, useSavePublicCertificate } from "@nexus/services/control";
import { Badge, Button, Card, EmptyState, Input, Select, Skeleton } from "@nexus/ui-core";
import { useState } from "react";
import { useControlFormat } from "../../app/format";
import { FormModal } from "./FormModal";
import { PUBLIC_CERT_STATUS, REPORT_KEY, STANDARD_KEY, optionsOf } from "./labels";

const STATUSES = Object.keys(PUBLIC_CERT_STATUS) as Trust.Certification["status"][];

/** Certificates as the public reads them. */
export function PublicCertificates({ canManage }: { readonly canManage: boolean }) {
  const t = useControlText();
  const fmt = useControlFormat();
  const query = usePublicCertificates();
  const [open, setOpen] = useState<Trust.Certification | "new" | null>(null);
  return (
    <Card headingAs="h3" title={t("p14.pub.certificates")}>
      <div className="space-y-3">
        {canManage && (
          <Button className="min-h-11" onClick={() => setOpen("new")}>
            {t("p14.pub.newCertificate")}
          </Button>
        )}
        {query.isPending ? (
          <Skeleton className="h-16" />
        ) : query.isError ? (
          <EmptyState tone="error" />
        ) : (
          <ul
            aria-label={t("p14.pub.certificates")}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {query.data.items.map((row) => (
              <li key={row.id} className="space-y-1 break-words text-body-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{row.name}</span>
                  <Badge tone={PUBLIC_CERT_STATUS[row.status].tone}>
                    {t(PUBLIC_CERT_STATUS[row.status].key)}
                  </Badge>
                </p>
                <p className="text-text-secondary">
                  {row.validUntil &&
                    `${t("p14.validUntil", { date: fmt.date(row.validUntil) })} · `}
                  {t(REPORT_KEY[row.reportAccess])}
                </p>
                {canManage && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    aria-label={t("p14.pub.changeOf", { name: row.name })}
                    onClick={() => setOpen(row)}
                  >
                    {t("p14.pub.change")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {open !== null && (
        <CertificateModal row={open === "new" ? null : open} onClose={() => setOpen(null)} />
      )}
    </Card>
  );
}

function CertificateModal({
  row,
  onClose,
}: {
  readonly row: Trust.Certification | null;
  readonly onClose: () => void;
}) {
  const t = useControlText();
  const save = useSavePublicCertificate();
  const [form, setForm] = useState<Trust.CertificationInput>({
    standard: row?.standard ?? "iso_27001",
    name: row?.name ?? "",
    issuer: row?.issuer ?? "",
    status: row?.status ?? "planned",
    validFrom: row?.validFrom ?? null,
    validUntil: row?.validUntil ?? null,
    reportAccess: row?.reportAccess ?? "none",
  });
  const dated = form.status === "certified" || form.status === "expired";
  const file = row?.reportFileId ?? null;
  // Dates and a shared report belong only to the states that allow them.
  const input: Trust.CertificationInput = {
    ...form,
    validFrom: dated ? form.validFrom : null,
    validUntil: dated ? form.validUntil : null,
    reportAccess: form.status === "certified" && file !== null ? form.reportAccess : "none",
  };
  const ready = Trust.CertificationSchema.safeParse({
    ...input,
    id: "new",
    reportFileId: input.reportAccess === "none" ? null : file,
  }).success;
  return (
    <FormModal
      title={row?.name ?? t("p14.pub.newCertificate")}
      description={t("p14.pub.certificateHint")}
      ready={ready}
      pending={save.isPending}
      onSave={() => save.mutateAsync({ id: row?.id ?? null, input })}
      onClose={onClose}
    >
      <Select
        label={t("p14.pub.standard")}
        options={optionsOf(t, STANDARD_KEY)}
        value={form.standard}
        onChange={(event) =>
          setForm({ ...form, standard: event.target.value as Trust.Certification["standard"] })
        }
      />
      <Input
        label={t("p14.pub.name")}
        maxLength={200}
        value={form.name}
        onChange={(event) => setForm({ ...form, name: event.target.value })}
      />
      <Input
        label={t("p14.pub.issuer")}
        maxLength={200}
        value={form.issuer}
        onChange={(event) => setForm({ ...form, issuer: event.target.value })}
      />
      <Select
        label={t("p14.col.status")}
        options={STATUSES.map((value) => ({ value, label: t(PUBLIC_CERT_STATUS[value].key) }))}
        value={form.status}
        onChange={(event) =>
          setForm({ ...form, status: event.target.value as Trust.Certification["status"] })
        }
      />
      {dated && (
        <>
          <Input
            type="date"
            label={t("p14.pub.from")}
            value={form.validFrom ?? ""}
            onChange={(event) => setForm({ ...form, validFrom: event.target.value || null })}
          />
          <Input
            type="date"
            label={t("p14.pub.until")}
            value={form.validUntil ?? ""}
            onChange={(event) => setForm({ ...form, validUntil: event.target.value || null })}
          />
        </>
      )}
      {form.status === "certified" && file !== null && (
        <Select
          label={t("p14.pub.report")}
          options={optionsOf(t, REPORT_KEY)}
          value={form.reportAccess}
          onChange={(event) =>
            setForm({
              ...form,
              reportAccess: event.target.value as Trust.Certification["reportAccess"],
            })
          }
        />
      )}
      {input.reportAccess === "none" && file !== null && (
        <p className="text-body-sm text-text-secondary">{t("p14.pub.reportGone")}</p>
      )}
    </FormModal>
  );
}
