import {
  VisitorPassStatusSchema,
  type VisitorPass,
  type VisitorPassStatus,
} from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useVisitorPasses } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

export const card = "min-w-0 space-y-1 break-words rounded-lg border border-border-default p-3";

/** Visitor passes (M60): no phone numbers; identity documents as kind + last 4 only (D192 rule 5). */
export function PassesTab() {
  const t = useText();
  const [status, setStatus] = useState<VisitorPassStatus | "">("");
  const passes = useVisitorPasses(status === "" ? {} : { status });
  const options = [
    { value: "", label: t("m60.filter.allStatuses") },
    ...VisitorPassStatusSchema.options.map((value) => ({
      value,
      label: t(`m60.pass.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m60.tab.passes")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m60.filter.status")}
          options={options}
          value={status}
          onChange={(event) => setStatus(event.target.value as VisitorPassStatus | "")}
        />
      </div>
      {!passes.data ? (
        <TimeQueryState query={passes} />
      ) : passes.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m60.tab.passes")} className="grid gap-2 sm:grid-cols-2">
          {passes.data.items.map((pass) => (
            <PassCard key={pass.id} pass={pass} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PassCard({ pass }: { readonly pass: VisitorPass }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });

  return (
    <li className={card}>
      <h3 className="font-semibold">{pass.visitorName}</h3>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m60.pass.kind.${camel(pass.kind)}`)}</Badge>
        <Badge>{t(`m60.pass.status.${camel(pass.status)}`)}</Badge>
      </div>
      <p>{pass.purpose}</p>
      {pass.organisation && <p className="text-text-secondary">{pass.organisation}</p>}
      <p className="text-body-sm">
        {t("m60.pass.expected", { from: time(pass.expectedFrom), to: time(pass.expectedTo) })}
      </p>
      {pass.badgeNumber && (
        <p className="text-body-sm">{t("m60.pass.badge", { badge: pass.badgeNumber })}</p>
      )}
      {pass.idDocumentKind && pass.idDocumentLast4 && (
        <p className="text-body-sm">
          {t("m60.pass.idDocument", {
            kind: t(`m60.pass.idKind.${camel(pass.idDocumentKind)}`),
            last4: pass.idDocumentLast4,
          })}
        </p>
      )}
      {pass.checkedInAt && (
        <p className="text-body-sm">
          {t("m60.pass.checkedInAt", { time: time(pass.checkedInAt) })}
        </p>
      )}
      {pass.checkedOutAt && (
        <p className="text-body-sm">
          {t("m60.pass.checkedOutAt", { time: time(pass.checkedOutAt) })}
        </p>
      )}
      {pass.deniedReason && (
        <p className="text-body-sm">{t("m60.pass.deniedReason", { reason: pass.deniedReason })}</p>
      )}
    </li>
  );
}
