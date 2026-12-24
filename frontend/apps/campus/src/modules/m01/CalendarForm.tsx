import { zodResolver } from "@hookform/resolvers/zod";
import {
  AcademicCalendarSchema,
  AcademicPeriodKindSchema,
  DisplayCalendarSchema,
  type AcademicCalendar,
  type AcademicPeriodKind,
} from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useSaveCalendar } from "@nexus/services";
import { Button, Card, IconButton, Input, Select, useToast } from "@nexus/ui-core";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { useRuntime } from "../../app/TenantRuntime";
import { newPeriodId } from "./calendarYears";
import { CalendarHolidaysCard } from "./CalendarHolidaysCard";
import { applyServerErrors, DISPLAY_CALENDAR_KEY } from "./formErrors";

const PERIOD_KIND_KEY: Readonly<Record<AcademicPeriodKind, MessageKey>> = {
  term: "m01.calendar.kind.term",
  semester: "m01.calendar.kind.semester",
  trimester: "m01.calendar.kind.trimester",
  session: "m01.calendar.kind.session",
  block: "m01.calendar.kind.block",
};

export interface CalendarFormProps {
  /** The academic year to edit; give the form a `key` per year. */
  readonly active: AcademicCalendar;
  readonly online: boolean;
}

function previewDisplayDate(
  startsOn: string | undefined,
  calendar: AcademicCalendar["displayCalendar"] | undefined,
  locale: string,
): string | null {
  if (!startsOn || !calendar) return null;
  try {
    return formatDate(startsOn, {
      locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
      calendar,
    });
  } catch {
    return null;
  }
}

/** Academic year range, periods, holidays and display calendar (M01, G-3). */
export function CalendarForm({ active, online }: CalendarFormProps) {
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const saveCalendar = useSaveCalendar(active.institutionId);

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setError,
    formState: { errors },
  } = useForm<AcademicCalendar>({
    resolver: zodResolver(AcademicCalendarSchema),
    defaultValues: active,
  });

  const periods = useFieldArray({ control, name: "periods", keyName: "fieldKey" });
  const holidays = useFieldArray({ control, name: "holidays", keyName: "fieldKey" });

  // The form starts filled; a saved or refetched year fills it again.
  const shown = useRef(active);
  useEffect(() => {
    if (shown.current === active) return;
    shown.current = active;
    reset(active);
  }, [active, reset]);

  const displayOptions = useMemo(
    () =>
      DisplayCalendarSchema.options.map((value) => ({
        value,
        label: t(DISPLAY_CALENDAR_KEY[value]),
      })),
    [t],
  );
  const periodKindOptions = useMemo(
    () =>
      AcademicPeriodKindSchema.options.map((value) => ({
        value,
        label: t(PERIOD_KIND_KEY[value]),
      })),
    [t],
  );

  const displayPreview = previewDisplayDate(watch("startsOn"), watch("displayCalendar"), locale);
  const onSubmit = handleSubmit(async (data) => {
    try {
      await saveCalendar.mutateAsync({
        calendarId: active.id,
        data: {
          academicYear: data.academicYear,
          startsOn: data.startsOn,
          endsOn: data.endsOn,
          periods: data.periods,
          holidays: data.holidays,
          displayCalendar: data.displayCalendar,
        },
      });
      toast.show({ tone: "success", title: t("m01.calendar.saved") });
    } catch (error) {
      if (error instanceof ApiRequestError && error.error.code === "conflict") {
        const byName = error.error.details?.[0]?.path === "academicYear";
        setError(byName ? "academicYear" : "startsOn", {
          type: "server",
          message: t(byName ? "m01.calendar.nameTaken" : "m01.calendar.datesTaken"),
        });
      } else if (!applyServerErrors(error, setError)) {
        toast.show({ tone: "danger", title: t("m01.setup.saveFailed") });
      }
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-6">
      <Card title={t("m01.calendar.heading")}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label={t("m01.calendar.academicYear")}
            required
            error={errors.academicYear?.message}
            {...register("academicYear")}
          />
          <Input
            type="date"
            label={t("m01.calendar.startsOn")}
            required
            error={errors.startsOn?.message}
            {...register("startsOn")}
          />
          <Input
            type="date"
            label={t("m01.calendar.endsOn")}
            required
            error={errors.endsOn?.message}
            {...register("endsOn")}
          />
          <Select
            label={t("m01.calendar.displayCalendar")}
            options={displayOptions}
            description={
              displayPreview
                ? t("m01.calendar.displayPreview", { date: displayPreview })
                : undefined
            }
            error={errors.displayCalendar?.message}
            {...register("displayCalendar")}
          />
        </div>
      </Card>

      <Card
        title={t("m01.calendar.periodsHeading")}
        actions={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!online}
            onClick={() =>
              periods.append({
                id: newPeriodId(),
                kind: "term",
                name: "",
                startsOn: watch("startsOn") || active.startsOn,
                endsOn: watch("endsOn") || active.endsOn,
              })
            }
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m01.calendar.addPeriod")}
          </Button>
        }
      >
        {periods.fields.length === 0 ? (
          <p className="text-body-sm text-text-muted">{t("m01.calendar.noPeriods")}</p>
        ) : (
          <div className="space-y-4">
            {periods.fields.map((field, index) => {
              const rowErr = errors.periods?.[index];
              const rowMessage = rowErr?.message ?? rowErr?.root?.message;
              return (
                <div
                  key={field.fieldKey}
                  className="space-y-2 rounded-md border border-border-default bg-bg-raised p-4"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_10rem_10rem_10rem_auto] lg:items-end">
                    <Input
                      label={t("m01.calendar.periodName")}
                      required
                      error={rowErr?.name?.message}
                      {...register(`periods.${index}.name`)}
                    />
                    <Select
                      label={t("m01.calendar.periodKind")}
                      options={periodKindOptions}
                      error={rowErr?.kind?.message}
                      {...register(`periods.${index}.kind`)}
                    />
                    <Input
                      type="date"
                      label={t("m01.calendar.periodStartsOn")}
                      required
                      error={rowErr?.startsOn?.message}
                      {...register(`periods.${index}.startsOn`)}
                    />
                    <Input
                      type="date"
                      label={t("m01.calendar.periodEndsOn")}
                      required
                      error={rowErr?.endsOn?.message}
                      {...register(`periods.${index}.endsOn`)}
                    />
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!online}
                      icon={<Trash2 className="h-4 w-4 text-danger-text" />}
                      aria-label={t("m01.calendar.removePeriod", {
                        name: watch(`periods.${index}.name`) || String(index + 1),
                      })}
                      onClick={() => periods.remove(index)}
                    />
                  </div>
                  {rowMessage && (
                    <p className="text-body-sm text-danger-text" role="alert">
                      {rowMessage}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <CalendarHolidaysCard
        fields={holidays.fields}
        append={holidays.append}
        remove={holidays.remove}
        register={register}
        watch={watch}
        errors={errors}
        defaultDate={watch("startsOn") || active.startsOn}
        online={online}
      />

      <div className="flex justify-end">
        <Button type="submit" loading={saveCalendar.isPending} disabled={!online}>
          {t("common.save")}
        </Button>
      </div>
    </form>
  );
}
