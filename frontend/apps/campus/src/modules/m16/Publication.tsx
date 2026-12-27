import type { TimetableSlot, TimetablePrint } from "@nexus/contracts";
import { useText, formatDate, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import {
  useDraftSlots,
  usePublishTimetable,
  useTimetablePaper,
  useClassGroups,
  useSubjects,
  useSubjectOfferings,
  useSubjectOfferingsByIds,
  useRooms,
} from "@nexus/services";
import { useState, useRef } from "react";
import { flushSync } from "react-dom";
import { Button, Select, Paper, printPaper, Card } from "@nexus/ui-core";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { useStaffOptions } from "./LoadTab";
import { formatWeekday } from "./WeekTab";

export function Publication({
  group,
  manage,
  slots,
}: {
  group: string;
  manage: boolean;
  slots: readonly TimetableSlot[];
}) {
  const t = useText();
  const runtime = useRuntime();
  const papers = useTimetablePaper();
  const action = useOnlineAction();
  const sending = useOnlineAction();
  const draft = useDraftSlots(group, manage);
  const publish = usePublishTimetable(group);
  const ids = draft.data?.ids ?? [];
  const pending = slots.filter((s) => ids.includes(s.id));
  const groups = useClassGroups().data?.items ?? [];
  const rooms = useRooms().data?.items ?? [];
  // One class names the year; the teaching load of that year names all its teachers.
  const offers = useSubjectOfferings(null, group).data?.items ?? [];
  const subjects = useSubjects().data?.items ?? [];
  const staff = useStaffOptions(offers);
  const [kind, setKind] = useState<TimetablePrint["kind"]>("class");
  const [selected, select] = useState("");
  const [copy, set] = useState<TimetableSlot[]>();
  const taught = useSubjectOfferingsByIds(
    [...slots, ...(copy ?? [])].map((row) => row.subjectOfferingId),
  ).data;
  const owner = useRef<HTMLDivElement>(null);
  const categories = [
    { value: "class", label: t("m16.week.classGroup") },
    { value: "staff", label: t("m16.publish.teacher") },
    { value: "room", label: t("m16.addDialog.room") },
  ] as const;
  const targets =
    kind === "class"
      ? groups.filter((g) => g.id === group).map((g) => ({ value: g.id, label: g.name }))
      : kind === "staff"
        ? staff.map((s) => ({ value: s.id, label: s.label }))
        : rooms.map((r) => ({ value: r.id, label: r.name }));
  const target = targets.find((o) => o.value === selected) ?? targets[0];
  const date = (v: string) =>
    formatDate(v, {
      locale: isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale,
      timeZone: "UTC",
    });
  function list(rows: readonly TimetableSlot[]) {
    return (
      <ul className="divide-y">
        {rows.map((s) => {
          const o = taught?.find((o) => o.id === s.subjectOfferingId);
          return (
            <li key={s.id} className="break-words py-2">
              {[
                formatWeekday(s.weekday, runtime.locale),
                t("m16.week.timeRange", { start: s.start, end: s.end }),
                groups.find((g) => g.id === o?.classGroupId)?.name,
                subjects.find((a) => a.id === o?.subjectId)?.name,
                rooms.find((r) => r.id === s.roomId)?.name,
                ...s.staffProfileIds.map((id) => staff.find((a) => a.id === id)?.label),
                date(s.effectiveFrom) + (s.effectiveTo ? " – " + date(s.effectiveTo) : ""),
              ]
                .filter(Boolean)
                .join(" · ")}
            </li>
          );
        })}
      </ul>
    );
  }
  async function print() {
    if (!target) return;
    try {
      const fresh = await papers.mutateAsync({ kind, id: target.value });
      if (!owner.current) return;
      flushSync(() => set(fresh));
      await printPaper(owner.current);
    } finally {
      papers.reset();
      set(undefined);
    }
  }
  return (
    <div ref={owner} className="space-y-3">
      {manage && ids.length > 0 && (
        <Card title={t("common.paper.draft")}>
          {list(pending)}
          <ConfirmButton
            action={sending}
            label={t("m16.publish.action")}
            title={t("m16.publish.action")}
            description={t("m16.publish.review")}
            ready={pending.length === ids.length}
            onConfirm={() => sending.run(() => publish.mutateAsync(ids), "m16.publish.done")}
          >
            {list(pending)}
          </ConfirmButton>
        </Card>
      )}
      <ActionResult action={sending} />
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label={t("m16.publish.by")}
          options={[...categories]}
          value={kind}
          disabled={action.busy}
          onChange={(e) => {
            setKind(categories.find((o) => o.value === e.target.value)!.value);
            select("");
          }}
        />
        {kind !== "class" && (
          <Select
            label={categories.find((o) => o.value === kind)!.label}
            value={target?.value ?? ""}
            disabled={action.busy}
            options={targets}
            onChange={(e) => select(e.target.value)}
          />
        )}
        <Button
          variant="secondary"
          disabled={!target || action.disabled}
          onClick={() => void action.run(print, "m74.export.printed")}
        >
          {t("m16.publish.print")}
        </Button>
      </div>
      <ActionResult action={action} />
      {copy && (
        <Paper
          format="a4"
          heading={runtime.tenantName}
          logoUrl={runtime.logoUrl}
          locale={runtime.locale}
          printOnly
          sensitive
        >
          <h1>{target?.label}</h1>
          {list(copy)}
        </Paper>
      )}
    </div>
  );
}
