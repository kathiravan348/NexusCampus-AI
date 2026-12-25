import type { ReportCard } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCalendars, useTenant } from "@nexus/services";

type Card = Pick<ReportCard, "academicYearId" | "periodId">;

function TermIn({ institutionId, card }: { readonly institutionId: string; readonly card: Card }) {
  const year = useCalendars(institutionId).data?.items.find(
    (row) => row.id === card.academicYearId,
  );
  if (!year) return null;
  const term = year.periods.find((row) => row.id === card.periodId);
  return <>{[term?.name, year.academicYear].filter(Boolean).join(" · ")}</>;
}

/** Term and academic year of a card, for example "Term 1 · 2026-27". */
export function TermLabel({ card }: { readonly card: Card }) {
  const t = useText();
  const institutions = useTenant().data?.institutions ?? [];
  if (institutions.length === 0) return <>{t("m22.list.term")}</>;
  return (
    <>
      {institutions.map((row) => (
        <TermIn key={row.id} institutionId={row.id} card={card} />
      ))}
    </>
  );
}
