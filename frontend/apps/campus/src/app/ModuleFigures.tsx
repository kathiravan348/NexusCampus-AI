import type { ModuleFigures as Figures } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useModuleFigures } from "@nexus/services";
import { FigureList } from "./FigureList";
import { FigureTrends } from "./FigureTrends";
import { useRuntime } from "./TenantRuntime";

type ModuleId = Figures["moduleId"];

/** The few numbers that matter on the page of one module (D343). Nothing for people without figures there. */
export function ModuleFigures({ moduleId }: { readonly moduleId: ModuleId }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const { data, isError } = useModuleFigures(moduleId);
  if (data === undefined || data.figures.length === 0) return null;
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = formatDateTime(data.generatedAt, { locale: shown, timeZone });
  return (
    <section aria-labelledby={`module-figures-${moduleId}`} className="space-y-3 print:hidden">
      <div className="space-y-1">
        <h2
          id={`module-figures-${moduleId}`}
          className="text-section-title font-semibold text-text-primary"
        >
          {t("m28.figures.module")}
        </h2>
        <p className="text-body-sm text-text-secondary">
          <time dateTime={data.generatedAt}>{t("m28.page.asOf", { time })}</time>
          {isError && <span> {t("m28.figures.failed")}</span>}
        </p>
      </div>
      <FigureList figures={data.figures} linked={false} />
      {data.series.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer content-center text-body-sm text-brand-primary-text">
            {t("m28.figures.overTime")}
          </summary>
          <FigureTrends series={data.series} />
        </details>
      )}
    </section>
  );
}
