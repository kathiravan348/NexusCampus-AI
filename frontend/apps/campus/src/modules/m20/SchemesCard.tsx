import type { GradingScheme } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useGradingSchemes, useTenant } from "@nexus/services";
import { Badge, Button, Card } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { SCHEME_LABELS } from "./labels";
import { SchemeDialog } from "./SchemeDialog";

/** The grading schemes, for staff who manage the academic structure (NEX-810). */
export function SchemesCard({ online }: { readonly online: boolean }) {
  const t = useText();
  const { locale } = useRuntime();
  const local = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const schemes = useGradingSchemes();
  const institutions = useTenant().data?.institutions ?? [];
  const [editing, setEditing] = useState<GradingScheme | "new" | null>(null);
  const rows = schemes.data?.items ?? [];

  return (
    <Card title={t("m20.scheme.title")}>
      <div className="space-y-4">
        {schemes.data && rows.length === 0 && <p>{t("m20.scheme.empty")}</p>}
        <ul className="space-y-3">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border-default p-3"
            >
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2 break-words font-semibold">
                  {row.name} <Badge tone="neutral">{t(SCHEME_LABELS[row.kind])}</Badge>
                </p>
                {institutions.length > 1 && (
                  <p className="text-body-sm text-text-secondary">
                    {institutions.find((item) => item.id === row.institutionId)?.name}
                  </p>
                )}
                <p className="text-body-sm break-words text-text-secondary">
                  {[...row.bands]
                    .sort((a, b) => b.minPercent - a.minPercent)
                    .map((band) =>
                      t("m20.scheme.band", {
                        code: band.code,
                        from: formatNumber(band.minPercent, local),
                      }),
                    )
                    .join(" · ")}
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={!online}
                aria-label={t("m15.write.editNamed", { name: row.name })}
                onClick={() => setEditing(row)}
              >
                {t("common.edit")}
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="secondary" disabled={!online} onClick={() => setEditing("new")}>
          {t("m20.scheme.add")}
        </Button>
        {editing !== null && (
          <SchemeDialog
            scheme={editing === "new" ? null : editing}
            institutions={institutions}
            online={online}
            onClose={() => setEditing(null)}
          />
        )}
      </div>
    </Card>
  );
}
