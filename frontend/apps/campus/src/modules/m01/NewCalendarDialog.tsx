import { zodResolver } from "@hookform/resolvers/zod";
import { DisplayCalendarSchema, type AcademicCalendar } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  ApiRequestError,
  NewAcademicYearSchema,
  useSaveCalendar,
  type NewAcademicYear,
} from "@nexus/services";
import { Button, Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { nextYear } from "./calendarYears";
import { DISPLAY_CALENDAR_KEY, applyServerErrors } from "./formErrors";

export interface NewCalendarDialogProps {
  readonly institutionId: string;
  /** The latest year of the institution; `null` when this is its first one. */
  readonly last: AcademicCalendar | null;
  readonly online: boolean;
  readonly onClose: () => void;
  readonly onCreated: (calendarId: string) => void;
}

/** Creates an academic year: the first one, or the next one with last year's terms (NEX-787). */
export function NewCalendarDialog({
  institutionId,
  last,
  online,
  onClose,
  onCreated,
}: NewCalendarDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useSaveCalendar(institutionId);
  const [copy, setCopy] = useState(true);
  const canCopy = last !== null && last.periods.length > 0;
  const proposal = last && nextYear(last, true);

  const { register, handleSubmit, setError, formState } = useForm<NewAcademicYear>({
    resolver: zodResolver(NewAcademicYearSchema),
    defaultValues: {
      academicYear: proposal?.academicYear ?? "",
      startsOn: proposal?.startsOn ?? "",
      endsOn: proposal?.endsOn ?? "",
      displayCalendar: proposal?.displayCalendar ?? "gregory",
    },
  });
  const { errors } = formState;

  const onSubmit = handleSubmit(async (values) => {
    // Dates changed by hand win: a copied term outside them is left out, one across the edge is cut.
    const periods = (canCopy && copy && proposal ? proposal.periods : []).flatMap((p) => {
      const startsOn = p.startsOn < values.startsOn ? values.startsOn : p.startsOn;
      const endsOn = p.endsOn > values.endsOn ? values.endsOn : p.endsOn;
      return startsOn <= endsOn ? [{ ...p, startsOn, endsOn }] : [];
    });
    try {
      const created = await save.mutateAsync({
        calendarId: null,
        data: { ...values, periods, holidays: [] },
      });
      toast.show({ tone: "success", title: t("m01.calendar.created") });
      onCreated(created.id);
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
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(last ? "m01.calendar.createNext" : "m01.calendar.createFirst")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="new-year-form" loading={save.isPending} disabled={!online}>
            {t("m01.calendar.create")}
          </Button>
        </>
      }
    >
      <form
        id="new-year-form"
        onSubmit={(e) => void onSubmit(e)}
        noValidate
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      >
        <Input
          label={t("m01.calendar.academicYear")}
          description={t("m01.calendar.yearHint")}
          required
          error={errors.academicYear && (errors.academicYear.message ?? t("common.required"))}
          {...register("academicYear")}
        />
        <Select
          label={t("m01.calendar.displayCalendar")}
          options={DisplayCalendarSchema.options.map((value) => ({
            value,
            label: t(DISPLAY_CALENDAR_KEY[value]),
          }))}
          {...register("displayCalendar")}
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
        {canCopy && (
          <Checkbox
            containerClassName="sm:col-span-2"
            label={t("m01.calendar.copyLast", { year: last.academicYear })}
            description={t("m01.calendar.copyHint")}
            checked={copy}
            onCheckedChange={(checked) => setCopy(checked === true)}
          />
        )}
      </form>
    </Modal>
  );
}
