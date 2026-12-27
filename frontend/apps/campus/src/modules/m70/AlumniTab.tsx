import { AlumnusStatusSchema, type Alumnus, type AlumnusStatus } from "@nexus/contracts";
import { isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAlumni, usePrograms } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { WriteNotice } from "./DialogFooter";
import { AlumnusDialog } from "./AlumnusDialogs";
import { ConsentActions } from "./ConsentActions";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

const STATUS_TONE: Readonly<Record<AlumnusStatus, "success" | "warning" | "neutral">> = {
  active: "success",
  unsubscribed: "warning",
  deceased: "neutral",
};

const EMPTY_PROGRAMS = new Map<string, string>();
const ProgramNamesContext = createContext<ReadonlyMap<string, string>>(EMPTY_PROGRAMS);

function ProgramNamesProvider({ children }: { readonly children: ReactNode }) {
  const programs = usePrograms();
  const names = useMemo(
    () => new Map((programs.data?.items ?? []).map((program) => [program.id, program.name])),
    [programs.data],
  );
  return <ProgramNamesContext.Provider value={names}>{children}</ProgramNamesContext.Provider>;
}

function countryName(code: string, locale: string): string {
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  try {
    return new Intl.DisplayNames([safeLocale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Alumni directory (M70, `m70.alumni.read`).
 * Renders alumni in server order; email and phone appear only as the server returns them
 * (the server blanks non-consenting rows), and `mailto:` / `tel:` links only on consenting rows.
 */
export function AlumniTab({ canReadPrograms }: { readonly canReadPrograms: boolean }) {
  const content = <AlumniContent />;
  return canReadPrograms ? <ProgramNamesProvider>{content}</ProgramNamesProvider> : content;
}

function AlumniContent() {
  const t = useText();
  const [status, setStatus] = useState<AlumnusStatus | "">("");
  const [year, setYear] = useState("");
  const [knownYears, setKnownYears] = useState<readonly number[]>([]);

  const alumniFilter = {
    ...(status === "" ? {} : { status }),
    ...(year === "" ? {} : { graduationYear: Number(year) }),
  };
  const paging = usePageState(JSON.stringify(alumniFilter));
  const alumni = useAlumni({ ...alumniFilter, ...pageOf(paging) });

  const rows = alumni.data?.items ?? null;

  useEffect(() => {
    if (!rows || rows.length === 0) return;
    setKnownYears((prev) => {
      const merged = new Set(prev);
      for (const row of rows) merged.add(row.graduationYear);
      if (merged.size === prev.length) return prev;
      return [...merged].sort((a, b) => b - a);
    });
  }, [rows]);

  const statusOptions = [
    { value: "", label: t("m70.filter.allStatuses") },
    ...AlumnusStatusSchema.options.map((value) => ({
      value,
      label: t(`m70.alumnus.status.${camel(value)}`),
    })),
  ];

  const yearOptions = [
    { value: "", label: t("m70.filter.allYears") },
    ...knownYears.map((value) => ({ value: String(value), label: String(value) })),
  ];

  return (
    <WriteNotice>
      <section className="space-y-4">
        <h2 className="text-section-title font-semibold">{t("m70.tab.alumni")}</h2>
        <AlumnusDialog />
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m70.filter.status")}
              options={statusOptions}
              value={status}
              onChange={(event) => setStatus(event.target.value as AlumnusStatus | "")}
            />
          </div>
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m70.filter.graduationYear")}
              options={yearOptions}
              value={year}
              onChange={(event) => setYear(event.target.value)}
            />
          </div>
        </div>
        {!rows ? (
          <TimeQueryState query={alumni} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("m70.alumnus.empty")} />
        ) : (
          <ul aria-label={t("m70.tab.alumni")} className="space-y-3">
            {rows.map((alumnus) => (
              <AlumnusCard key={alumnus.id} alumnus={alumnus} />
            ))}
          </ul>
        )}
        <Pager state={paging} data={alumni.data} loading={alumni.isPlaceholderData} />
      </section>
    </WriteNotice>
  );
}

function AlumnusCard({ alumnus }: { readonly alumnus: Alumnus }) {
  const t = useText();
  const { locale } = useRuntime();
  const programNames = useContext(ProgramNamesContext);
  const none = t("m70.common.none");

  const programme =
    alumnus.programmeId !== null ? (programNames.get(alumnus.programmeId) ?? none) : none;

  const country = alumnus.country !== null ? countryName(alumnus.country, locale) : null;
  const location =
    alumnus.city !== null && country !== null
      ? t("m70.alumnus.locationCityCountry", { city: alumnus.city, country })
      : (alumnus.city ?? country ?? none);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{alumnus.name}</h3>
        <Badge tone={STATUS_TONE[alumnus.status]}>
          {t(`m70.alumnus.status.${camel(alumnus.status)}`)}
        </Badge>
        <Badge tone={alumnus.consentToContact ? "success" : "neutral"}>
          {t(
            alumnus.consentToContact
              ? "m70.alumnus.consent.agreed"
              : "m70.alumnus.consent.noContact",
          )}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
        <span>{t("m70.alumnus.graduationYear", { year: String(alumnus.graduationYear) })}</span>
        <span>{t("m70.alumnus.programme", { programme })}</span>
        <span>{t("m70.alumnus.location", { location })}</span>
        <span>{t("m70.alumnus.employer", { employer: alumnus.employer ?? none })}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-text-primary">
        <span>
          <span className="text-text-secondary">{t("m70.alumnus.email")}</span>
          {alumnus.email !== null && alumnus.consentToContact ? (
            <a
              href={`mailto:${alumnus.email}`}
              className="inline-flex min-h-11 items-center underline"
            >
              {alumnus.email}
            </a>
          ) : (
            (alumnus.email ?? none)
          )}
        </span>
        <span>
          <span className="text-text-secondary">{t("m70.alumnus.phone")}</span>
          {alumnus.phone !== null && alumnus.consentToContact ? (
            <a
              href={`tel:${alumnus.phone}`}
              className="inline-flex min-h-11 items-center underline"
            >
              {alumnus.phone}
            </a>
          ) : (
            (alumnus.phone ?? none)
          )}
        </span>
      </div>
      <AlumnusDialog alumnus={alumnus} />
      <ConsentActions alumnus={alumnus} />
    </li>
  );
}
