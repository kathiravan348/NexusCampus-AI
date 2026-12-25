import { AttendanceSessionInputSchema, type AttendanceSession } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useWriteAttendanceSession, useTimetableSlots, useDraftSlots } from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

export function SessionSetup({
  group,
  session,
  blocked,
  manage,
  select,
}: {
  group: string;
  session: AttendanceSession | undefined;
  blocked: boolean;
  manage: boolean;
  select: (id: string) => void;
}) {
  const t = useText();
  const create = useOnlineAction();
  const advance = useOnlineAction();
  const save = useWriteAttendanceSession();
  const [date, setDate] = useState("");
  const [slot, setSlot] = useState("");
  const drafts = useDraftSlots(group, manage);
  const slots = useTimetableSlots(group);
  const periods = (slots.data?.items ?? []).filter(
    (s) =>
      (!manage || (drafts.data && !drafts.data.ids.includes(s.id))) &&
      s.weekday === (new Date(date).getUTCDay() || 7) &&
      s.effectiveFrom <= date &&
      (!s.effectiveTo || s.effectiveTo >= date),
  );
  const data = AttendanceSessionInputSchema.safeParse({
    classGroupId: group,
    date,
    timetableSlotId: slot || null,
  });
  const next = session?.status === "open" ? "submit" : "lock";
  const label = t(next === "submit" ? "m17.lifecycle.submit" : "m17.lifecycle.lock");
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ConfirmButton
        action={create}
        title={t("m17.lifecycle.create")}
        label={t("m17.lifecycle.create")}
        confirmLabel={t("common.save")}
        description={t("m17.lifecycle.help")}
        ready={data.success && (!slot || periods.some((s) => s.id === slot))}
        keepOnFailure
        onConfirm={() =>
          create.run(async () => {
            if (data.success) select((await save.mutateAsync(data.data)).id);
          }, "m17.lifecycle.saved")
        }
      >
        <Input
          type="date"
          label={t("m17.lifecycle.date")}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setSlot("");
          }}
        />
        <Select
          label={t("m17.lifecycle.period")}
          value={slot}
          options={[
            { label: t("m17.mode.daily"), value: "" },
            ...periods.map((s) => ({ label: s.start + " – " + s.end, value: s.id })),
          ]}
          onChange={(e) => setSlot(e.target.value)}
        />
        {create.result && !create.result.ok && <ActionResult action={create} />}
      </ConfirmButton>
      {create.result?.ok && <ActionResult action={create} />}
      {session && session.status !== "locked" && (
        <ConfirmButton
          key={session.id + next}
          action={advance}
          label={label}
          title={label}
          description={t("m17.lifecycle.close")}
          confirmLabel={label}
          ready={!blocked}
          onConfirm={() =>
            advance.run(async () => {
              await save.mutateAsync({ id: session.id, action: next });
            }, "m17.lifecycle.saved")
          }
        />
      )}
      <ActionResult action={advance} />
    </div>
  );
}
