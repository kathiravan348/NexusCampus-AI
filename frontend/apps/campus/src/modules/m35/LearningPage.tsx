import { useText } from "@nexus/i18n";
import { useCourseSpaces, useMe } from "@nexus/services";
import { Button, EmptyState, Select } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { LearningPathView } from "./LearningPathView";
import { MasteryList, readFailed } from "./MasteryList";
import { TutorSessions } from "./TutorSessions";
import { TutorSettingsForm } from "./TutorSettingsForm";

type Tab = "mastery" | "paths" | "settings" | "sessions";

export function LearningPage() {
  const t = useText();
  const spaces = useCourseSpaces();
  const me = useMe();
  const [spaceId, setSpaceId] = useState("");
  const [requestedTab, setTab] = useState<Tab>("mastery");
  const buttons = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const profiles = me.data?.roleProfiles ?? [];
  const staff = profiles.filter((p) => p.kind === "staff" && p.status === "active");
  const learner =
    !staff.length && profiles.some((p) => p.kind === "learner" && p.status === "active");
  const manage = !learner && me.data?.permissions.includes("m35.tutor.manage");
  const visible = (spaces.data?.items ?? []).filter(
    (s) => manage || learner || staff.some((p) => s.staffProfileIds.includes(p.id)),
  );
  const selected = visible.find((s) => s.id === spaceId) ?? visible[0];
  const tabs: Tab[] = ["mastery", "paths"];
  if (manage) tabs.push("settings");
  if (!learner && me.data?.permissions.includes("m35.transcript.read")) tabs.push("sessions");
  const tab = tabs.includes(requestedTab) ? requestedTab : "mastery";

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m35.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m35.page.intro")}</p>
        <LastSynced updatedAt={spaces.dataUpdatedAt} />
      </header>
      {readFailed(spaces) || readFailed(me) ? (
        <EmptyState
          tone="error"
          title={t("common.error")}
          action={
            <Button
              onClick={() => {
                void spaces.refetch();
                void me.refetch();
              }}
            >
              {t("common.retry")}
            </Button>
          }
        />
      ) : !me.data || !spaces.data ? (
        <p role="status">{t("common.loading")}</p>
      ) : !selected ? (
        <EmptyState title={t("m35.page.empty")} />
      ) : (
        <>
          <Select
            label={t("m35.page.space")}
            value={selected.id}
            onChange={(e) => setSpaceId(e.target.value)}
            options={visible.map((s) => ({ value: s.id, label: s.title }))}
          />
          <div role="tablist" aria-label={t("m35.nav.title")} className="flex flex-wrap gap-2">
            {tabs.map((item, i) => (
              <button
                type="button"
                key={item}
                role="tab"
                aria-selected={item === tab}
                aria-controls="m35-panel"
                id={`m35-tab-${item}`}
                tabIndex={item === tab ? 0 : -1}
                ref={(button) => {
                  buttons.current[item] = button;
                }}
                className="rounded-md border border-border-default px-3 py-2 text-text-primary aria-selected:bg-bg-surface aria-selected:font-semibold aria-selected:underline focus-visible:ring-2 focus-visible:ring-brand-primary"
                onClick={() => setTab(item)}
                onKeyDown={(e) => {
                  const forward = getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
                  const indices: Record<string, number> = {
                    Home: 0,
                    End: tabs.length - 1,
                    ArrowRight: i + forward,
                    ArrowLeft: i - forward,
                  };
                  const index = indices[e.key];
                  if (index === undefined) return;
                  e.preventDefault();
                  const next = tabs[(index + tabs.length) % tabs.length]!;
                  setTab(next);
                  buttons.current[next]?.focus();
                }}
              >
                {t(`m35.tabs.${item}`)}
              </button>
            ))}
          </div>
          <section
            key={selected.id}
            id="m35-panel"
            role="tabpanel"
            aria-labelledby={`m35-tab-${tab}`}
            tabIndex={0}
          >
            {tab === "mastery" && <MasteryList spaceId={selected.id} staff={!learner} />}
            {tab === "paths" && <LearningPathView spaceId={selected.id} staff={!learner} />}
            {tab === "settings" && <TutorSettingsForm spaceId={selected.id} />}
            {tab === "sessions" && <TutorSessions spaceId={selected.id} />}
          </section>
        </>
      )}
    </div>
  );
}

export default LearningPage;
