import type { AidApplication, AidProgramme, AidSponsor } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useAidApplications,
  useAidEligibilityMatches,
  useAidMeansTests,
  useAidProgrammes,
  useGuardianRelationships,
  useLearners,
  usePeople,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { ApplicationActions, ApplyAction } from "./ApplicationActions";
import { ManageActions, MatchActions } from "./ManageActions";

export interface ApplicationsTabProps {
  readonly manage: boolean;
  readonly canApply: boolean;
  readonly guardian: boolean;
  readonly personId: string;
  readonly online: boolean;
  readonly sponsors?: readonly AidSponsor[] | undefined;
}

interface ApplicationListProps extends Omit<ApplicationsTabProps, "guardian" | "sponsors"> {
  readonly programmes: readonly AidProgramme[];
  readonly openProgrammes: readonly AidProgramme[];
  readonly linkedPersonIds?: readonly string[];
}

const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";
const heading = "text-section-title font-semibold text-text-primary";
const applicationTone = { approved: "success", rejected: "danger" } as const;

export function ApplicationsTab({ guardian, sponsors, ...access }: ApplicationsTabProps) {
  const t = useText();
  const { timeZone } = useRuntime();
  const date = useCalendarDate();
  const programmes = useAidProgrammes();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format();
  const rows = programmes.data?.items ?? [];
  const open = rows.filter((row) => row.active && row.opensOn <= today && today <= row.closesOn);
  const openIds = new Set(open.map((row) => row.id));
  const visible = access.canApply && !access.manage && sponsors === undefined ? open : rows;
  const sponsorNames = new Map(sponsors?.map((row) => [row.id, row.name]));
  const listProps = { ...access, programmes: rows, openProgrammes: open };

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h2 className={heading}>{t("m87.programme.title")}</h2>
        {!programmes.data ? (
          <TimeQueryState query={programmes} />
        ) : visible.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m87.programme.title")} className="space-y-2">
            {visible.map((row) => (
              <li className={card} key={row.id}>
                <h3 className="font-semibold">{row.name}</h3>
                {openIds.has(row.id) && <Badge tone="success">{t("m87.programme.open")}</Badge>}
                <p>
                  {row.sponsorId === null
                    ? t("m87.programme.institutionSponsor")
                    : (sponsorNames.get(row.sponsorId) ?? t("m87.programme.externalSponsor"))}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {t("m87.programme.dates", { start: date(row.opensOn), end: date(row.closesOn) })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      {access.canApply && guardian ? (
        <GuardianApplications {...listProps} />
      ) : (
        (access.manage || access.canApply) && <ApplicationList {...listProps} />
      )}
    </div>
  );
}

function GuardianApplications(props: ApplicationListProps) {
  const relationships = useGuardianRelationships();
  const linkedPersonIds = relationships.data?.items
    .filter((row) => row.guardianPersonId === props.personId)
    .map((row) => row.learnerPersonId);

  return (
    <>
      {!relationships.data && <TimeQueryState query={relationships} />}
      <ApplicationList {...props} linkedPersonIds={linkedPersonIds ?? []} />
    </>
  );
}

function ApplicationList({
  manage,
  canApply,
  online,
  personId,
  linkedPersonIds = [],
  programmes,
  openProgrammes,
}: ApplicationListProps) {
  const t = useText();
  const applications = useAidApplications();
  const learners = useLearners();
  const people = usePeople();
  const [selected, setSelected] = useState<string | null>(null);
  const names = new Map(
    people.data?.items.map((row) => [row.id, row.preferredName || row.legalName]),
  );
  const ownPeople = new Set([personId, ...linkedPersonIds]);
  const ownLearners =
    learners.data?.items
      .filter((row) => ownPeople.has(row.personId))
      .map((row) => ({
        value: row.id,
        label: names.get(row.personId) ?? row.learnerNumber,
        institutionId: row.institutionId,
      })) ?? [];
  const ownIds = new Set(ownLearners.map((row) => row.value));
  const learnerNames = new Map(
    learners.data?.items.map((row) => [row.id, names.get(row.personId) ?? row.learnerNumber]),
  );
  const programmeNames = new Map(programmes.map((row) => [row.id, row.name]));
  const title = t(manage ? "m87.applications.all" : "m87.applications.own");
  const visible = applications.data?.items.filter((row) => manage || ownIds.has(row.learnerId));

  return (
    <section className="space-y-3">
      <h2 className={heading}>{title}</h2>
      {canApply && (
        <ApplyAction programmes={openProgrammes} learners={ownLearners} online={online} />
      )}
      {!visible || (!manage && !learners.data) ? (
        <TimeQueryState query={!visible ? applications : learners} />
      ) : visible.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={title} className="space-y-2">
          {visible.map((row) => (
            <ApplicationRow
              key={row.id}
              row={row}
              programmeNames={programmeNames}
              learnerName={learnerNames.get(row.learnerId) ?? t("m87.apply.learner")}
              manage={manage}
              canApply={canApply && ownIds.has(row.learnerId)}
              online={online}
              expanded={selected === row.id}
              toggle={() => setSelected(selected === row.id ? null : row.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ApplicationRow({
  row,
  programmeNames,
  learnerName,
  manage,
  canApply,
  online,
  expanded,
  toggle,
}: {
  readonly row: AidApplication;
  readonly programmeNames: ReadonlyMap<string, string>;
  readonly learnerName: string;
  readonly manage: boolean;
  readonly canApply: boolean;
  readonly online: boolean;
  readonly expanded: boolean;
  readonly toggle: () => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const detailsId = useId();
  const date = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const tone =
    row.status === "approved" || row.status === "rejected"
      ? applicationTone[row.status]
      : "neutral";
  return (
    <li className={card}>
      <h3 className="font-semibold" ref={headingRef} tabIndex={-1}>
        {programmeNames.get(row.programmeId) ?? t("m87.programme.unavailable")}
      </h3>
      <p>{learnerName}</p>
      <Badge tone={tone}>{t(`m87.applications.status.${camel(row.status)}`)}</Badge>
      {row.submittedAt && (
        <p>{t("m87.applications.submittedAt", { date: date(row.submittedAt) })}</p>
      )}
      {row.decidedAt && <p>{t("m87.applications.decidedAt", { date: date(row.decidedAt) })}</p>}
      {canApply && (
        <ApplicationActions application={row} online={online} focusTarget={headingRef} />
      )}
      <Button
        className="min-h-11"
        variant="secondary"
        aria-expanded={expanded}
        aria-controls={expanded ? detailsId : undefined}
        onClick={toggle}
      >
        {t(expanded ? "m87.applications.hide" : "m87.applications.details")}
      </Button>
      {expanded && (
        <div id={detailsId} className="space-y-3 border-t border-border-default pt-3">
          {row.statement && (
            <p className="whitespace-pre-wrap">
              {t("m87.applications.statement", { text: row.statement })}
            </p>
          )}
          {row.decisionNote && (
            <p className="whitespace-pre-wrap">
              {t("m87.applications.decisionNote", { text: row.decisionNote })}
            </p>
          )}
          <p>{t("m87.applications.documents", { count: row.documentFileIds.length })}</p>
          {manage && (
            <>
              <ManageActions application={row} online={online} focusTarget={headingRef} />
              <ManagedDetails
                applicationId={row.id}
                online={online}
                programmeNames={programmeNames}
              />
            </>
          )}
        </div>
      )}
    </li>
  );
}

function ManagedDetails({
  applicationId,
  online,
  programmeNames,
}: {
  readonly applicationId: string;
  readonly online: boolean;
  readonly programmeNames: ReadonlyMap<string, string>;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const means = useAidMeansTests(applicationId);
  const matches = useAidEligibilityMatches(applicationId);
  return (
    <div className="space-y-3">
      <h4 className="font-semibold">{t("m87.means.title")}</h4>
      {!means.data ? (
        <TimeQueryState query={means} />
      ) : means.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m87.means.title")} className="space-y-2">
          {means.data.items.map((row) => (
            <li key={row.id} className={card}>
              <Badge>{t(`m87.means.band.${camel(row.incomeBand)}`)}</Badge>
              <p>
                {t("m87.means.household", { count: formatNumber(row.householdSize, safeLocale) })}
              </p>
            </li>
          ))}
        </ul>
      )}
      <h4 className="font-semibold">{t("m87.match.title")}</h4>
      {!matches.data ? (
        <TimeQueryState query={matches} />
      ) : matches.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m87.match.title")} className="space-y-2">
          {matches.data.items.map((match) => (
            <MatchActions
              key={match.id}
              match={match}
              online={online}
              programmeNames={programmeNames}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
