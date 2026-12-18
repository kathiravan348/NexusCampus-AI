import type { SportTeam, SquadMember } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSportTeams } from "@nexus/services";
import { Badge, Button, EmptyState, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

/** Sports teams and squads (M65, `m65.sports.read`). Squads are rendered strictly as the server scopes them. */
export function TeamsTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const [includeInactive, setIncludeInactive] = useState(false);
  const [openTeamId, setOpenTeamId] = useState<string | null>(null);

  const teams = useSportTeams(canManage && includeInactive ? {} : { active: true });
  const staffName = useStaffName();

  const sorted = teams.data
    ? [...teams.data.items].sort((a, b) => a.name.localeCompare(b.name))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-section-title font-semibold">{t("m65.tab.teams")}</h2>
        {canManage && (
          <div className="flex min-h-11 items-center">
            <Switch
              label={t("m65.filter.includeInactive")}
              checked={includeInactive}
              onCheckedChange={(checked) => {
                setIncludeInactive(checked);
                setOpenTeamId(null);
              }}
            />
          </div>
        )}
      </div>
      {!sorted ? (
        <TimeQueryState query={teams} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m65.tab.teams")} className="space-y-3">
          {sorted.map((team) => {
            const open = openTeamId === team.id;
            const coaches = team.coachStaffProfileIds.map(staffName).join(", ");
            return (
              <TeamCard
                key={team.id}
                team={team}
                coaches={coaches}
                canManage={canManage}
                open={open}
                onToggle={() => setOpenTeamId(open ? null : team.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TeamCard({
  team,
  coaches,
  canManage,
  open,
  onToggle,
}: {
  readonly team: SportTeam;
  readonly coaches: string;
  readonly canManage: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{team.name}</h3>
            <Badge tone="neutral">{team.sport}</Badge>
            <Badge tone="info">{t(`m65.team.gender.${camel(team.gender)}`)}</Badge>
            {canManage && !team.active && <Badge tone="warning">{t("m65.badge.inactive")}</Badge>}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{team.ageGroup ?? t("m65.team.allAges")}</span>
            <span>{t("m65.team.coaches", { names: coaches })}</span>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={onToggle}
        >
          {t(open ? "m65.team.hideSquad" : "m65.team.showSquad")}
        </Button>
      </div>
      {open && <SquadList squad={team.squad} />}
    </li>
  );
}

function SquadList({ squad }: { readonly squad: readonly SquadMember[] }) {
  const t = useText();

  if (squad.length === 0) {
    return (
      <div className="border-t border-border-default pt-2">
        <EmptyState title={t("m65.team.emptySquad")} />
      </div>
    );
  }

  return (
    <ul
      aria-label={t("m65.team.squadHeading")}
      className="space-y-2 border-t border-border-default pt-2"
    >
      {squad.map((member) => (
        <SquadMemberRow key={member.learnerId} member={member} />
      ))}
    </ul>
  );
}

function SquadMemberRow({ member }: { readonly member: SquadMember }) {
  const t = useText();
  const learnerName = usePatientName("learner", member.learnerId);

  return (
    <li className="min-w-0 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-text-primary">{learnerName}</span>
          {member.captain && <Badge tone="brand">{t("m65.team.captain")}</Badge>}
        </div>
        <span className="text-text-secondary">{member.position ?? t("m65.common.none")}</span>
      </div>
    </li>
  );
}
