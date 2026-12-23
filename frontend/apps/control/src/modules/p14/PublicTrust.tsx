import type { Trust } from "@nexus/contracts";
import { useControlText } from "@nexus/i18n/control";
import { usePublicStatus, useSetServiceState, useStaffCan } from "@nexus/services/control";
import { Badge, Button, Card, EmptyState, Select, Skeleton } from "@nexus/ui-core";
import { useState } from "react";
import { FormModal } from "./FormModal";
import { SERVICE_STATE, partName } from "./labels";
import { PublicCertificates } from "./PublicCertificates";
import { PublicIncidents } from "./PublicIncidents";

const STATES = Object.keys(SERVICE_STATE) as Trust.ServiceState[];

/** What everyone reads on the public trust page; `ctl.trust.manage` changes it (M82, D269). */
export function PublicTrust() {
  const t = useControlText();
  const canManage = useStaffCan()("ctl.trust.manage");
  const status = usePublicStatus();
  const [part, setPart] = useState<Trust.ServiceComponent | null>(null);
  return (
    <section className="space-y-3">
      <h2 className="font-sans text-section-title text-text-primary">{t("p14.pub.title")}</h2>
      <p className="max-w-prose text-body-sm text-text-secondary">{t("p14.pub.intro")}</p>
      <Card headingAs="h3" title={t("p14.pub.status")}>
        {status.isPending ? (
          <Skeleton className="h-16" />
        ) : status.isError ? (
          <EmptyState tone="error" />
        ) : (
          <div className="space-y-3">
            <p className="flex flex-wrap items-center gap-2">
              {t("p14.pub.overall")}
              <Badge tone={SERVICE_STATE[status.data.overall].tone}>
                {t(SERVICE_STATE[status.data.overall].key)}
              </Badge>
            </p>
            <ul aria-label={t("p14.pub.status")} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {status.data.components.map((row) => (
                <li key={row.code} className="flex flex-wrap items-center gap-2 text-body-sm">
                  <span className="font-medium">{partName(t, row.code)}</span>
                  <Badge tone={SERVICE_STATE[row.status].tone}>
                    {t(SERVICE_STATE[row.status].key)}
                  </Badge>
                  {canManage && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      aria-label={t("p14.pub.changeOf", { name: partName(t, row.code) })}
                      onClick={() => setPart(row)}
                    >
                      {t("p14.pub.change")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <PublicIncidents
        canManage={canManage}
        parts={status.data?.components.map(({ code }) => code) ?? []}
      />
      <PublicCertificates canManage={canManage} />
      {part && <StateModal part={part} onClose={() => setPart(null)} />}
    </section>
  );
}

function StateModal({
  part,
  onClose,
}: {
  readonly part: Trust.ServiceComponent;
  readonly onClose: () => void;
}) {
  const t = useControlText();
  const save = useSetServiceState();
  const [status, setStatus] = useState(part.status);
  return (
    <FormModal
      title={partName(t, part.code)}
      description={t("p14.pub.statusHint")}
      ready={status !== part.status}
      pending={save.isPending}
      onSave={() => save.mutateAsync({ code: part.code, input: { status } })}
      onClose={onClose}
    >
      <Select
        label={t("p14.col.status")}
        options={STATES.map((value) => ({ value, label: t(SERVICE_STATE[value].key) }))}
        value={status}
        onChange={(event) => setStatus(event.target.value as Trust.ServiceState)}
      />
    </FormModal>
  );
}
