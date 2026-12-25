import type { FinancialYear, Institution, LedgerAccount } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { CloseYearDialog } from "./CloseYearDialog";
import { OpeningDialog } from "./OpeningDialog";
import { YearDialog } from "./YearDialog";

interface Props {
  readonly years: readonly FinancialYear[];
  readonly accounts: readonly LedgerAccount[];
  /** Institutions whose books the viewer may set up; none hides the buttons. */
  readonly institutions: readonly Institution[];
  readonly online: boolean;
}

type Open =
  | { readonly kind: "edit"; readonly year: FinancialYear | null }
  | { readonly kind: "opening" | "close"; readonly year: FinancialYear };

/** Financial years with their opening balances and closing (NEX-808). */
export function YearsTab({ years, accounts, institutions, online }: Props) {
  const t = useText();
  const { locale } = useRuntime();
  const local = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const [open, setOpen] = useState<Open | null>(null);
  const canManage = institutions.length > 0;
  const onClose = () => setOpen(null);
  const date = (value: string) => formatDate(value, { locale: local });

  return (
    <div className="space-y-3">
      {canManage && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!online && <span>{t("common.offline")}</span>}
          <Button disabled={!online} onClick={() => setOpen({ kind: "edit", year: null })}>
            {t("m19.years.add")}
          </Button>
        </div>
      )}
      {years.length === 0 ? (
        <EmptyState title={t("m19.years.empty")} description={t("m19.years.emptyText")} />
      ) : (
        <ul className="space-y-2">
          {years.map((year) => (
            <li
              key={year.id}
              className="space-y-2 rounded-md border border-border-default bg-bg-raised p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-body font-semibold break-words">{year.name}</span>
                <Badge tone={year.status === "open" ? "success" : "neutral"}>
                  {t(year.status === "open" ? "m19.years.open" : "m19.status.closed")}
                </Badge>
              </div>
              <p className="text-body-sm text-text-secondary">
                {date(year.startsOn)} – {date(year.endsOn)}
                {institutions.length > 1 &&
                  ` · ${institutions.find((row) => row.id === year.institutionId)?.name ?? ""}`}
              </p>
              {year.openingCurrencies.length > 0 && (
                <p className="text-body-sm text-text-secondary">
                  {t("m19.years.openingIn", { currencies: year.openingCurrencies.join(", ") })}
                </p>
              )}
              {canManage && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-11"
                    disabled={!online}
                    onClick={() => setOpen({ kind: "edit", year })}
                  >
                    {t("common.edit")}
                  </Button>
                  {year.status === "open" && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-h-11"
                        disabled={!online}
                        onClick={() => setOpen({ kind: "opening", year })}
                      >
                        {t("m19.opening.button")}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-h-11"
                        disabled={!online}
                        onClick={() => setOpen({ kind: "close", year })}
                      >
                        {t("m19.close.button")}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {open?.kind === "edit" && (
        <YearDialog
          year={open.year}
          institutions={institutions}
          online={online}
          onClose={onClose}
        />
      )}
      {open?.kind === "opening" && (
        <OpeningDialog year={open.year} accounts={accounts} online={online} onClose={onClose} />
      )}
      {open?.kind === "close" && (
        <CloseYearDialog year={open.year} accounts={accounts} online={online} onClose={onClose} />
      )}
    </div>
  );
}
