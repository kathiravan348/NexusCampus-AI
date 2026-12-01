import { useText } from "@nexus/i18n";
import { useCredentialTemplates } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";

const STATUS_TONE = { draft: "neutral", active: "success", retired: "warning" } as const;

/** Credential templates (issuers only): kind, format, validity, status and the award criteria. */
export function TemplateList() {
  const t = useText();
  const templates = useCredentialTemplates();

  if (!templates.data || readFailed(templates))
    return <LoadState {...(templates.isError && { retry: templates.refetch })} />;
  if (templates.data.items.length === 0) return <EmptyState title={t("m45.templates.empty")} />;

  return (
    <ul aria-label={t("m45.templates.label")} className="space-y-3">
      {templates.data.items.map((row) => (
        <li
          key={row.id}
          className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <div className="space-y-1">
            <h2 className="break-words font-semibold">{row.name}</h2>
            <p className="break-words text-body-sm text-text-secondary">{row.code}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{t(`m45.kind.${camel(row.kind)}`)}</Badge>
            <Badge tone={STATUS_TONE[row.status]}>{t(`m45.templateStatus.${row.status}`)}</Badge>
          </div>
          <p className="text-body-sm">
            {t(`m45.format.${camel(row.format)}`)} ·{" "}
            {row.validityMonths === null
              ? t("m45.templates.noExpiry")
              : t("m45.templates.validity", { months: row.validityMonths })}
          </p>
          <p className="whitespace-pre-wrap break-words text-body-sm">
            {t("m45.templates.criteria", { criteria: row.criteria })}
          </p>
        </li>
      ))}
    </ul>
  );
}
