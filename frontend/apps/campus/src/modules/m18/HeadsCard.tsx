import type { FeeHead, Institution } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Badge, Button, Card } from "@nexus/ui-core";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { HeadDialog } from "./HeadDialog";

export interface HeadsCardProps {
  readonly heads: readonly FeeHead[];
  readonly institutions: readonly Institution[];
  /** The viewer may add and change fee heads. */
  readonly canManage: boolean;
}

/** What the institution charges for: tuition, lab, exam and so on. */
export function HeadsCard({ heads, institutions, canManage }: HeadsCardProps) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const [head, setHead] = useState<FeeHead | "new" | null>(null);
  const rate = (points: number) =>
    t("m18.plans.percentValue", {
      value: formatNumber(points / 100, isPseudoLocale(locale) ? SOURCE_LOCALE : locale, {
        maximumFractionDigits: 2,
      }),
    });

  return (
    <Card title={t("m18.plans.headsTitle")}>
      {canManage && (
        <Button
          size="sm"
          variant="secondary"
          className="mb-3"
          disabled={!online || institutions.length === 0}
          onClick={() => setHead("new")}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("m18.setup.addHead")}
        </Button>
      )}
      {heads.length === 0 ? (
        <p className="text-body-sm text-text-muted">{t("m18.plans.headsEmpty")}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {heads.map((row) => (
            <li
              key={row.id}
              className="min-w-0 space-y-1.5 rounded-md border border-border-default bg-bg-raised p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <p className="break-words text-body font-medium text-text-primary">{row.name}</p>
                <Badge tone="neutral">{row.code}</Badge>
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="ms-auto"
                    disabled={!online}
                    aria-label={t("m15.write.editNamed", { name: row.name })}
                    onClick={() => setHead(row)}
                  >
                    {t("common.edit")}
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="info">
                  {t("m18.plans.taxRate", { rate: rate(row.taxRateBasisPoints) })}
                </Badge>
                <Badge tone={row.refundable ? "success" : "neutral"}>
                  {t(row.refundable ? "m18.plans.refundable" : "m18.plans.nonRefundable")}
                </Badge>
                <Badge tone={row.active ? "success" : "neutral"}>
                  {t(row.active ? "common.active" : "common.inactive")}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
      {head !== null && (
        <HeadDialog
          head={head === "new" ? null : head}
          institutions={institutions}
          online={online}
          onClose={() => setHead(null)}
        />
      )}
    </Card>
  );
}
