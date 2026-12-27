import {
  FixtureStatusSchema,
  type Fixture,
  type FixtureOutcome,
  type FixtureStatus,
  type House,
  type SportTeam,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useHouses, useSportFixtures, useSportTeams } from "@nexus/services";
import { Badge, Button, EmptyState, Input, Select } from "@nexus/ui-core";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { FixtureContributionsList } from "./ContributionDialog";
import { FixtureActions } from "./FixtureActions";
import { AddFixtureDialog } from "./FixtureDialogs";
import { card } from "./TeamsTab";

const HousesContext = createContext<ReadonlyMap<string, House>>(new Map());

const STATUS_TONE: Readonly<Record<FixtureStatus, "info" | "success" | "danger" | "warning">> = {
  scheduled: "info",
  played: "success",
  cancelled: "danger",
  postponed: "warning",
};

const OUTCOME_TONE: Readonly<Record<FixtureOutcome, "success" | "neutral" | "warning">> = {
  win: "success",
  draw: "neutral",
  loss: "warning",
};

function HousesProvider({
  canManage,
  children,
}: {
  readonly canManage: boolean;
  readonly children: ReactNode;
}) {
  const houses = useHouses(canManage ? {} : { active: true });
  const byId = useMemo(
    () => new Map((houses.data?.items ?? []).map((h) => [h.id, h])),
    [houses.data],
  );
  return <HousesContext.Provider value={byId}>{children}</HousesContext.Provider>;
}

/** Fixtures and results (M65, `m65.sports.read`). Contributions load only when a played fixture is opened. */
export function FixturesTab({
  canManage,
  canReadHouses,
}: {
  readonly canManage: boolean;
  readonly canReadHouses: boolean;
}) {
  const content = <FixturesContent canManage={canManage} />;
  return canReadHouses ? <HousesProvider canManage={canManage}>{content}</HousesProvider> : content;
}

function FixturesContent({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const houses = useContext(HousesContext);
  const [teamId, setTeamId] = useState("");
  const [status, setStatus] = useState<FixtureStatus | "">("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [openFixtureId, setOpenFixtureId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const teams = useSportTeams(canManage ? {} : { active: true });
  const fixturesFilter = {
    ...(teamId ? { teamId } : {}),
    ...(status ? { status } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
  const paging = usePageState(JSON.stringify(fixturesFilter));
  const fixtures = useSportFixtures({ ...fixturesFilter, ...pageOf(paging) });

  const teamById = useMemo(
    () => new Map((teams.data?.items ?? []).map((team) => [team.id, team.name])),
    [teams.data],
  );
  const teamOptions = useMemo(() => {
    const sorted = [...(teams.data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    return [
      { value: "", label: t("m65.filter.allTeams") },
      ...sorted.map((team) => ({ value: team.id, label: team.name })),
    ];
  }, [teams.data, t]);
  const statusOptions = [
    { value: "", label: t("m65.filter.allStatuses") },
    ...FixtureStatusSchema.options.map((value) => ({
      value,
      label: t(`m65.fixture.status.${camel(value)}`),
    })),
  ];

  const setFilter =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setOpenFixtureId(null);
    };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m65.tab.fixtures")}</h2>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <AddFixtureDialog
              teams={teams.data?.items ?? []}
              houses={[...houses.values()]}
              onNotice={setNotice}
            />
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m65.action.offline")}</p>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m65.filter.team")}
            options={teamOptions}
            value={teamId}
            onChange={(e) => setFilter(setTeamId)(e.target.value)}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m65.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(e) => setFilter(setStatus)(e.target.value as FixtureStatus | "")}
          />
        </div>
        <div className="min-w-40 max-w-48 flex-1">
          <Input
            type="date"
            label={t("m65.filter.from")}
            value={from}
            onChange={(e) => setFilter(setFrom)(e.target.value)}
          />
        </div>
        <div className="min-w-40 max-w-48 flex-1">
          <Input
            type="date"
            label={t("m65.filter.to")}
            value={to}
            onChange={(e) => setFilter(setTo)(e.target.value)}
          />
        </div>
      </div>
      {!fixtures.data ? (
        <TimeQueryState query={fixtures} />
      ) : fixtures.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m65.tab.fixtures")} className="space-y-3">
          {fixtures.data.items.map((fixture) => {
            const open = openFixtureId === fixture.id;
            return (
              <FixtureCard
                key={fixture.id}
                fixture={fixture}
                teamName={teamById.get(fixture.teamId) ?? t("m65.common.unknownTeam")}
                teams={teams.data?.items ?? []}
                open={open}
                onToggle={() => setOpenFixtureId(open ? null : fixture.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={fixtures.data} loading={fixtures.isPlaceholderData} />
    </section>
  );
}

function FixtureCard({
  fixture,
  teamName,
  teams,
  open,
  onToggle,
  onNotice,
}: {
  readonly fixture: Fixture;
  readonly teamName: string;
  readonly teams: readonly SportTeam[];
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const houses = useContext(HousesContext);
  const house =
    fixture.opponentKind === "house" && fixture.houseId !== null
      ? houses.get(fixture.houseId)
      : undefined;
  const opponentLabel = house?.name ?? fixture.opponentName;
  const played =
    fixture.status === "played" &&
    fixture.ourScore !== null &&
    fixture.theirScore !== null &&
    fixture.outcome !== null;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{teamName}</h3>
            <span className="inline-flex items-center gap-1.5 text-body-sm font-medium text-text-primary">
              {house && (
                <span
                  aria-hidden="true"
                  className="inline-block size-3.5 shrink-0 rounded-full border border-border-default"
                  style={{ backgroundColor: house.colour }}
                />
              )}
              {t("m65.fixture.opponent", { opponent: opponentLabel })}
            </span>
            <Badge tone="neutral">
              {t(`m65.fixture.opponentKind.${camel(fixture.opponentKind)}`)}
            </Badge>
            <Badge tone="neutral">{t(`m65.fixture.homeAway.${camel(fixture.homeAway)}`)}</Badge>
            <Badge tone={STATUS_TONE[fixture.status]}>
              {t(`m65.fixture.status.${camel(fixture.status)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{formatDateTime(fixture.startsAt, { locale: safeLocale, timeZone })}</span>
            <span>{fixture.venue}</span>
            {played && (
              <>
                <span className="font-semibold text-text-primary">
                  {t("m65.fixture.score", {
                    ours: fixture.ourScore!,
                    theirs: fixture.theirScore!,
                  })}
                </span>
                <Badge tone={OUTCOME_TONE[fixture.outcome!]}>
                  {t(`m65.fixture.outcome.${camel(fixture.outcome!)}`)}
                </Badge>
              </>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FixtureActions fixture={fixture} teams={teams} onNotice={onNotice} />
          {played && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              aria-expanded={open}
              onClick={onToggle}
            >
              {t(open ? "m65.fixture.hideContributions" : "m65.fixture.showContributions")}
            </Button>
          )}
        </div>
      </div>
      {played && open && <FixtureContributionsList fixtureId={fixture.id} />}
    </li>
  );
}
