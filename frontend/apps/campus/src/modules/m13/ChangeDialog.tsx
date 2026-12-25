import {
  LearnerChangeSchema,
  type LearnerChange,
  type Learner,
  type Enrolment,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useLearnerChange, useClassGroups } from "@nexus/services";
import { Button, Input, Select, Modal, Checkbox } from "@nexus/ui-core";
import { useState, useId } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";

export function ChangeDialog({
  learner,
  name,
  rows,
  online,
}: {
  learner: Learner;
  name: string;
  rows: readonly Enrolment[];
  online: boolean;
}) {
  const t = useText();
  const form = useId();
  const today = todayIn(useRuntime().timeZone);
  const save = useLearnerChange(learner.id);
  const groups = useClassGroups().data?.items ?? [];
  const active = rows.filter((e) => e.status === "active");
  type Action = LearnerChange["action"];
  const [action, setAction] = useState<Action | null>(null);
  const [confirmed, confirm] = useState(false);
  const [sourceId, source] = useState(active[0]?.id ?? "");
  const current = active.find((e) => e.id === sourceId);
  const choose = action === "move" || action === "return";
  const targets = groups.filter(
    (g) =>
      g.institutionId === learner.institutionId &&
      (action !== "move" ||
        (current &&
          g.id !== current.classGroupId &&
          g.programId === current.programId &&
          g.academicYearId === current.academicYearId)),
  );
  const actions: Action[] = [];
  if (learner.retentionState !== "active") return null;
  if (learner.status === "withdrawn") actions.push("return");
  if (learner.status === "enrolled" || learner.status === "on_leave") {
    if (active.length) actions.push("move");
    actions.push(learner.status === "enrolled" ? "pause" : "resume", "withdraw");
  }
  function close() {
    setAction(null);
    confirm(false);
    save.reset();
  }
  return (
    <>
      {actions.map((key) => (
        <Button
          key={key}
          size="sm"
          variant="secondary"
          disabled={!online}
          onClick={() => setAction(key)}
        >
          {t(`m13.change.${key}`)}
        </Button>
      ))}
      {action && (
        <Modal
          title={t(`m13.change.${action}`)}
          open
          onOpenChange={(open) => {
            if (!open && !save.isPending) close();
          }}
          footer={
            <FormFooter
              online={online}
              busy={save.isPending}
              disabled={!confirmed || (choose && !targets.length)}
              submitLabel={t("common.save")}
              form={form}
              onClose={close}
            />
          }
        >
          <form
            id={form}
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const result = LearnerChangeSchema.safeParse({
                action,
                expectedAt: learner.updatedAt,
                activeIds: active.map((e) => e.id),
                ...(action === "withdraw" ? { lastDay: data.get("lastDay") } : {}),
                ...(action === "move" ? { sourceId } : {}),
                ...(choose
                  ? {
                      enrolment: {
                        classGroupId: data.get("classGroupId"),
                        rollNumber: String(data.get("rollNumber") ?? "").trim() || null,
                        effectiveFrom: data.get("effectiveFrom"),
                      },
                    }
                  : {}),
              });
              if (result.success && online && confirmed && !save.isPending)
                save.mutate(result.data, { onSuccess: close });
            }}
          >
            <p>
              {name} · {learner.learnerNumber}
            </p>
            <FormAlert
              messageKey={
                save.isError
                  ? refusedPath(save.error)?.path === "capacity"
                    ? "m13.enrol.full"
                    : "m13.change.error"
                  : null
              }
            />
            {action === "move" && (
              <Select
                label={t("m13.change.source")}
                value={sourceId}
                onChange={(e) => source(e.target.value)}
                options={active.map((row) => ({
                  value: row.id,
                  label: groups.find((g) => g.id === row.classGroupId)?.name ?? row.classGroupId,
                }))}
              />
            )}
            {action === "withdraw" && (
              <Input
                name="lastDay"
                required
                label={t("m13.profile.leftOn")}
                type="date"
                max={today}
                min={learner.admissionDate}
                defaultValue={today}
              />
            )}
            {choose && (
              <>
                <Select
                  key={sourceId}
                  label={t("m13.enrol.group")}
                  name="classGroupId"
                  required
                  placeholder={t("common.selectOption")}
                  options={targets.map((g) => ({
                    value: g.id,
                    label: g.name + " (" + g.code + ")",
                  }))}
                />
                {!targets.length && <p>{t("m13.change.empty")}</p>}
                <Input
                  type="date"
                  required
                  label={t("m13.enrol.from")}
                  max={today}
                  defaultValue={today}
                  name="effectiveFrom"
                />
                <Input name="rollNumber" label={t("m13.enrol.roll")} maxLength={20} />
              </>
            )}
            <Checkbox
              label={t(action === "withdraw" ? "m13.change.end" : "m13.change.verify")}
              checked={confirmed}
              onCheckedChange={(v) => confirm(v === true)}
            />
          </form>
        </Modal>
      )}
    </>
  );
}
