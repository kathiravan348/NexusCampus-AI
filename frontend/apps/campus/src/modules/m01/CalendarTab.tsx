import type { Campus, Institution } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCalendars } from "@nexus/services";
import { Button, EmptyState, Select, Skeleton } from "@nexus/ui-core";
import { CalendarDays, Plus } from "lucide-react";
import { useState } from "react";
import { todayIn } from "../m02/accessShared";
import { CalendarForm } from "./CalendarForm";
import { currentYear } from "./calendarYears";
import { FirstWeekCard } from "./FirstWeekCard";
import { NewCalendarDialog } from "./NewCalendarDialog";

export interface CalendarTabProps {
  readonly institution: Institution;
  readonly campuses: readonly Campus[];
  readonly online: boolean;
}

/** The academic years of an institution (M01, G-3): pick one, edit it, or create the first or the next one. */
export function CalendarTab({ institution, campuses, online }: CalendarTabProps) {
  const t = useText();
  const calendars = useCalendars(institution.id);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (calendars.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (calendars.isError) {
    return (
      <EmptyState
        tone="error"
        title={t("m01.calendar.error")}
        action={
          <Button variant="secondary" onClick={() => void calendars.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  const years = calendars.data.items;
  const active =
    years.find((y) => y.id === pickedId) ??
    currentYear(years, todayIn(institution.locale.timeZone));
  const dialog = creating && (
    <NewCalendarDialog
      institutionId={institution.id}
      last={years[years.length - 1] ?? null}
      online={online}
      onClose={() => setCreating(false)}
      onCreated={(id) => {
        setPickedId(id);
        setCreating(false);
      }}
    />
  );

  if (!active) {
    return (
      <>
        <EmptyState
          icon={<CalendarDays className="h-6 w-6" />}
          title={t("m01.calendar.empty")}
          description={t("m01.calendar.emptyHint")}
          action={
            <Button disabled={!online} onClick={() => setCreating(true)}>
              {t("m01.calendar.createFirst")}
            </Button>
          }
        />
        {dialog}
      </>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Select
          label={t("m01.calendar.pickYear")}
          options={years.map((y) => ({ value: y.id, label: y.academicYear }))}
          value={active.id}
          onChange={(event) => setPickedId(event.target.value)}
          containerClassName="w-full sm:w-64"
        />
        <Button variant="secondary" disabled={!online} onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t("m01.calendar.createNext")}
        </Button>
      </div>
      <FirstWeekCard year={active} institution={institution} campuses={campuses} />
      <CalendarForm key={active.id} active={active} online={online} />
      {dialog}
    </div>
  );
}
