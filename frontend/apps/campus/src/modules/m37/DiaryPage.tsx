import { useText } from "@nexus/i18n";
import { useDiaryEntries, useMe, useRecordDiaryEntry } from "@nexus/services";
import { Banner, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { ModuleFigures } from "../../app/ModuleFigures";
import { LastSynced } from "../../app/LastSynced";
import { LoadState, readFailed } from "../m35/MasteryList";
import { DiaryDayList, usePendingDiaryEntries } from "./DiaryDayList";
import { DiaryEntryForm } from "./DiaryEntryForm";
import { LearnerField, useFirstLearners, useStartLearner } from "../../app/PersonField";

const inputClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary";

/** Today on this device as `YYYY-MM-DD` (the carer's phone is in the setting's time zone). */
function localToday() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
}

/** Early years diary (M37, L2): a child's day and new entries, also offline. Mobile first. */
export function DiaryPage() {
  const t = useText();
  const me = useMe();
  const { query: learners } = useFirstLearners();
  // Mounted with the page so outbox entries replay even after the form closes.
  const record = useRecordDiaryEntry();
  const pending = usePendingDiaryEntries();
  const [choice, setChoice] = useState("");
  const [date, setDate] = useState(localToday);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<"queued" | "saved" | null>(null);
  const learnerId = useStartLearner(choice);
  const entries = useDiaryEntries(learnerId || null, date);

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  if (!learners.data || readFailed(learners))
    return <LoadState {...(learners.isError && { retry: learners.refetch })} />;

  const canRecord = me.data.permissions.includes("m37.diary.record");

  return (
    <div className="mx-auto min-w-0 max-w-2xl space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m37.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m37.page.intro")}</p>
        <LastSynced updatedAt={entries.dataUpdatedAt} />
      </header>
      <ModuleFigures moduleId="M37" />
      {notice && (
        <Banner tone="info">{t(notice === "queued" ? "m37.page.queued" : "m37.page.saved")}</Banner>
      )}
      {learners.data.total === 0 ? (
        <EmptyState title={t("m37.page.noChildren")} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <LearnerField
              label={t("m37.page.child")}
              value={learnerId}
              onChange={(id) => {
                setChoice(id);
                setAdding(false);
              }}
            />
            <label className="block">
              {t("m37.page.date")}
              <input
                type="date"
                required
                className={inputClass}
                value={date}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value);
                  setAdding(false);
                }}
              />
            </label>
          </div>
          {adding && canRecord ? (
            <DiaryEntryForm
              key={learnerId + date}
              learnerId={learnerId}
              date={date}
              record={record.mutateAsync}
              onCancel={() => setAdding(false)}
              onSaved={(queued) => {
                setAdding(false);
                setNotice(queued ? "queued" : "saved");
              }}
            />
          ) : (
            canRecord &&
            learnerId !== "" && (
              <Button
                className="min-h-11 w-full sm:w-auto"
                onClick={() => {
                  setNotice(null);
                  setAdding(true);
                }}
              >
                {t("m37.page.record")}
              </Button>
            )
          )}
          {learnerId !== "" && <DiaryDayList learnerId={learnerId} date={date} pending={pending} />}
        </>
      )}
    </div>
  );
}

export default DiaryPage;
