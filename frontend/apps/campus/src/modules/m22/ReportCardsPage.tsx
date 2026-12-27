import { useText } from "@nexus/i18n";
import {
  ApiRequestError,
  useAiSettings,
  useClassGroups,
  useEntitlements,
  useMe,
  useNamesOfLearners,
  useReportCards,
} from "@nexus/services";
import { Button, EmptyState, Select, Skeleton } from "@nexus/ui-core";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { ClassField, useClassChoices } from "../../app/ClassField";
import { LastSynced } from "../../app/LastSynced";
import { Pager, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { Forbidden } from "../../pages/Forbidden";
import { AssistPanel } from "../m11/AssistPanel";
import { ClassSteps } from "./ClassSteps";
import { MakeCardsDialog } from "./MakeCardsDialog";
import { ReportCardList } from "./ReportCardList";
import { ReportCardView } from "./ReportCardView";
import { LearnerField, useFirstLearners } from "../../app/PersonField";

export function ReportCardsPage() {
  const t = useText();
  const online = useOnline();
  const me = useMe();
  const entitlements = useEntitlements();
  const canAsk =
    online &&
    !!me.data?.permissions.includes("m11.assist.use") &&
    !!entitlements.data?.items.some((entry) => entry.moduleId === "M11" && entry.enabled);
  const ai = useAiSettings(canAsk);
  const [assistOpen, setAssistOpen] = useState(false);
  const [groupId, setGroupId] = useState("");
  const [making, setMaking] = useState(false);
  const [learnerId, setLearnerId] = useState("");
  const [params, setParams] = useSearchParams();
  const cardId = params.get("card");
  const staff = !!me.data?.permissions.includes("m22.reports.read");
  const canPublish = staff && !!me.data?.permissions.includes("m22.reports.publish");
  // Staff also need the right to read learners; a family prints its own published cards.
  const canPrint = !staff || !!me.data?.permissions.includes("m13.learner.read");
  const groups = useClassGroups();
  const choices = useClassChoices(groupId);
  // Without a class the server looks for the cards of the chosen learner, who may stand far down the list.
  const wholeSchool = staff && groupId === "";
  const paging = usePageState();
  const cards = useReportCards({
    ...(wholeSchool ? { page: paging.page, pageSize: paging.pageSize } : {}),
    ...(wholeSchool && learnerId ? { learnerId } : {}),
    ...(staff && groupId ? { classGroupId: groupId } : {}),
  });
  const listed = cards.data?.items.find((card) => card.id === cardId);
  // A link can name a card that is not on the page that is shown.
  const linked = useReportCards(
    cardId === null ? {} : { cardId },
    cardId !== null && cards.data !== undefined && !cards.isPlaceholderData && !listed,
  );
  const opened = listed ?? (cardId === null ? undefined : linked.data?.items[0]);
  const family = useFirstLearners(undefined, me.data !== undefined && !staff);
  const { names } = useNamesOfLearners([
    ...(cards.data?.items ?? []).map((card) => card.learnerId),
    ...(opened ? [opened.learnerId] : []),
    ...(staff ? [] : family.rows.map((row) => row.id)),
  ]);
  const forbidden = (error: unknown) => error instanceof ApiRequestError && error.status === 403;
  if (forbidden(cards.error) || forbidden(me.error)) return <Forbidden />;

  const changeCard = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id === null) next.delete("card");
    else next.set("card", id);
    setParams(next);
  };
  const items = (cards.data?.items ?? []).filter((card) => staff || card.status === "published");
  const learners = [
    ...new Set([
      ...(staff ? [] : family.rows.map((row) => row.id)),
      ...items.map((card) => card.learnerId),
    ]),
  ];
  // A deep link can only select a card that the server returned for this viewer.
  const selected = opened && (staff || opened.status === "published") ? opened : undefined;
  const showAssist = canAsk && ai.data?.enabled;
  const shown = items.filter((card) => !learnerId || card.learnerId === learnerId);
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-page-title font-semibold text-text-primary">{t("m22.nav.title")}</h1>
          <p className="text-body text-text-secondary">{t("m22.page.intro")}</p>
          <LastSynced updatedAt={cards.dataUpdatedAt} />
        </div>
        {canPublish && cardId === null && (
          <Button className="min-h-11" disabled={!online} onClick={() => setMaking(true)}>
            {t("m22.make.title")}
          </Button>
        )}
        {showAssist && (
          <Button className="min-h-11" variant="secondary" onClick={() => setAssistOpen(true)}>
            {t("m22.page.askAssist")}
          </Button>
        )}
      </header>
      {cardId === null && me.data && (
        <div className="grid gap-3 sm:grid-cols-2">
          {staff && (
            <div className="flex flex-wrap items-end gap-3">
              <ClassField
                choices={choices}
                label={t("m22.filter.group")}
                allLabel={t("m22.filter.allGroups")}
                className="min-h-11"
                containerClassName="w-full sm:flex-1"
                value={groupId}
                onChange={(id) => {
                  setGroupId(id);
                  setLearnerId("");
                  paging.setPage(1);
                }}
              />
            </div>
          )}
          {wholeSchool && (
            <LearnerField
              label={t("m22.filter.learner")}
              noneLabel={t("m22.filter.allLearners")}
              className="min-h-11"
              value={learnerId}
              onChange={(id) => {
                setLearnerId(id);
                paging.setPage(1);
              }}
            />
          )}
          {!wholeSchool && (staff || learners.length > 1) && (
            <Select
              label={t("m22.filter.learner")}
              className="min-h-11"
              value={learnerId}
              options={[
                { value: "", label: t("m22.filter.allLearners") },
                ...learners.map((id) => ({
                  value: id,
                  label: names.get(id) ?? t("term.learner"),
                })),
              ]}
              onChange={(event) => setLearnerId(event.target.value)}
            />
          )}
        </div>
      )}
      {(cards.isError && !cards.data) || (me.isError && !me.data) ? (
        <EmptyState
          title={t("m22.page.failed")}
          tone="error"
          action={
            <Button
              className="min-h-11"
              onClick={() => {
                void me.refetch();
                void cards.refetch();
              }}
            >
              {t("common.retry")}
            </Button>
          }
        />
      ) : !online && (!me.data || !cards.data) ? (
        <EmptyState title={t("common.offline")} />
      ) : !me.data || !cards.data ? (
        <div role="status" aria-label={t("common.loading")}>
          <Skeleton className="h-24 w-full" />
        </div>
      ) : cardId !== null ? (
        <div className="space-y-4">
          <Button className="min-h-11" variant="secondary" onClick={() => changeCard(null)}>
            {t("m22.view.back")}
          </Button>
          {selected ? (
            <ReportCardView
              card={selected}
              learnerName={names.get(selected.learnerId)}
              canPublish={canPublish}
              canPrint={canPrint}
            />
          ) : linked.isFetching ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <EmptyState title={t("m22.view.unavailable")} />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {staff && groupId !== "" && (
            <ClassSteps cards={shown} canPublish={canPublish} canPrint={canPrint} />
          )}
          {cards.isPlaceholderData ? (
            <div role="status" aria-label={t("common.loading")}>
              <Skeleton className="h-24 w-full" />
            </div>
          ) : (
            <ReportCardList cards={shown} names={names} onOpen={changeCard} />
          )}
          {wholeSchool && <Pager state={paging} data={cards.data} loading={cards.isFetching} />}
        </div>
      )}
      {making && groups.data && (
        <MakeCardsDialog
          groups={groups.data.items}
          online={online}
          onClose={() => setMaking(false)}
          onMade={(id) => {
            setMaking(false);
            setLearnerId("");
            setGroupId(id);
          }}
        />
      )}
      {showAssist && <AssistPanel open={assistOpen} onOpenChange={setAssistOpen} />}
    </div>
  );
}

export default ReportCardsPage;
