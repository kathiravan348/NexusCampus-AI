import type { HomeFigures } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useHomeFigures } from "@nexus/services";
import { FigureList } from "./FigureList";
import { FigureTrends } from "./FigureTrends";
import { useRuntime } from "./TenantRuntime";

/** The first figures of the viewer's own work (NEX-853). Nothing for people without such a home, e.g. families. */
export function RoleFigures({ trends = false }: { readonly trends?: boolean }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const list = useHomeFigures();
  if (list.data === undefined || list.data.homes.length === 0) return null;
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = formatDateTime(list.data.generatedAt, { locale: shown, timeZone });

  return (
    <>
      {list.data.homes.map(({ home, figures, series }: HomeFigures["homes"][number]) => (
        <section key={home} aria-labelledby={`figures-${home}`} className="space-y-3">
          <div className="space-y-1">
            <h2
              id={`figures-${home}`}
              className="text-section-title font-semibold text-text-primary"
            >
              {t(`m28.figures.home.${home}`)}
            </h2>
            <p className="text-body-sm text-text-secondary">
              <time dateTime={list.data.generatedAt}>{t("m28.page.asOf", { time })}</time>
              {list.isError && <span> {t("m28.figures.failed")}</span>}
            </p>
          </div>
          <FigureList figures={figures} />
          {trends && <FigureTrends series={series} />}
        </section>
      ))}
    </>
  );
}
