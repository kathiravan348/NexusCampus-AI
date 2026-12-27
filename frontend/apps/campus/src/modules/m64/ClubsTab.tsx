import type { Club, ClubMembership, ClubRole } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useClubMemberships, useClubs } from "@nexus/services";
import { Badge, Button, EmptyState, Switch } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { ClubDialog } from "./ClubDialogs";
import { AddMemberDialog, LeaveClubButton } from "./ClubMemberDialogs";
import { card } from "./EventsTab";

export const CLUB_ROLE_TONE: Readonly<Record<ClubRole, "neutral" | "brand" | "info">> = {
  member: "neutral",
  captain: "brand",
  secretary: "info",
};

/** Clubs and memberships (M64, `m64.events.read`). Memberships load only when a club is opened. */
export function ClubsTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const [includeInactive, setIncludeInactive] = useState(false);
  const [openClubId, setOpenClubId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const clubs = useClubs(canManage && includeInactive ? {} : { active: true });
  const staffName = useStaffName();

  const sorted = clubs.data
    ? [...clubs.data.items].sort((a, b) => a.name.localeCompare(b.name))
    : null;
  const knownStaffIds = useMemo(
    () => [...new Set((clubs.data?.items ?? []).flatMap((c) => c.leaderStaffProfileIds))],
    [clubs.data],
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-section-title font-semibold">{t("m64.tab.clubs")}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {canManage && (
            <div className="flex min-h-11 items-center">
              <Switch
                label={t("m64.filter.includeInactive")}
                checked={includeInactive}
                onCheckedChange={(checked) => {
                  setIncludeInactive(checked);
                  setOpenClubId(null);
                }}
              />
            </div>
          )}
          <ClubDialog knownStaffIds={knownStaffIds} onNotice={setNotice} />
          {!online && canManage && (
            <span className="text-body-sm text-text-secondary">{t("m64.action.offline")}</span>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      {!sorted ? (
        <TimeQueryState query={clubs} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m64.tab.clubs")} className="space-y-3">
          {sorted.map((club) => {
            const open = openClubId === club.id;
            const leaders = club.leaderStaffProfileIds.map(staffName).join(", ");
            return (
              <ClubCard
                key={club.id}
                club={club}
                leaders={leaders}
                knownStaffIds={knownStaffIds}
                canManage={canManage}
                open={open}
                onToggle={() => setOpenClubId(open ? null : club.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ClubCard({
  club,
  leaders,
  knownStaffIds,
  canManage,
  open,
  onToggle,
  onNotice,
}: {
  readonly club: Club;
  readonly leaders: string;
  readonly knownStaffIds: readonly string[];
  readonly canManage: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const limit =
    club.maxMembers === null
      ? t("m64.club.noLimit")
      : t("m64.club.maxMembers", { count: club.maxMembers });

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{club.name}</h3>
            <Badge tone="neutral">{club.category}</Badge>
            {canManage && !club.active && <Badge tone="warning">{t("m64.badge.inactive")}</Badge>}
          </div>
          <p className="text-body-sm text-text-secondary">
            {t("m64.club.leaders", { names: leaders })}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{club.meetingPattern ?? t("m64.club.noMeetingPattern")}</span>
            <span>{limit}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ClubDialog club={club} knownStaffIds={knownStaffIds} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m64.club.hideMembers" : "m64.club.showMembers")}
          </Button>
        </div>
      </div>
      {open && <ClubMembersList club={club} onNotice={onNotice} />}
    </li>
  );
}

function ClubMembersList({
  club,
  onNotice,
}: {
  readonly club: Club;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const membershipsFilter = { clubId: club.id };
  const paging = usePageState(JSON.stringify(membershipsFilter));
  const memberships = useClubMemberships({ ...membershipsFilter, ...pageOf(paging) });

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body-sm font-medium text-text-primary">
          {t("m64.club.membersHeading")}
        </h4>
        <AddMemberDialog club={club} onNotice={onNotice} />
      </div>
      {!memberships.data ? (
        <TimeQueryState query={memberships} />
      ) : memberships.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m64.club.membersHeading")} className="space-y-2">
          {memberships.data.items.map((membership) => (
            <MembershipRow
              key={membership.id}
              club={club}
              membership={membership}
              onNotice={onNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={memberships.data} loading={memberships.isPlaceholderData} />
    </div>
  );
}

function MembershipRow({
  club,
  membership,
  onNotice,
}: {
  readonly club: Club;
  readonly membership: ClubMembership;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", membership.learnerId);

  return (
    <li className="min-w-0 space-y-1 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-text-primary">{learnerName}</span>
          <Badge tone={CLUB_ROLE_TONE[membership.role]}>
            {t(`m64.club.role.${camel(membership.role)}`)}
          </Badge>
          {membership.leftOn !== null && <Badge tone="warning">{t("m64.club.leftBadge")}</Badge>}
        </div>
        <LeaveClubButton club={club} membership={membership} onNotice={onNotice} />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-text-secondary">
        <span>
          {t("m64.club.joinedOn", {
            date: formatDate(membership.joinedOn, { locale: safeLocale, timeZone }),
          })}
        </span>
        {membership.leftOn !== null && (
          <span>
            {t("m64.club.leftOn", {
              date: formatDate(membership.leftOn, { locale: safeLocale, timeZone }),
            })}
          </span>
        )}
      </div>
    </li>
  );
}
