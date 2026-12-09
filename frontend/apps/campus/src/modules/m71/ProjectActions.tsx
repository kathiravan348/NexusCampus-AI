import {
  ResearchProjectInputSchema,
  ResearchProjectStatusInputSchema,
  type ResearchProject,
  type ResearchProjectStatusInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useMe,
  useProposeResearchProject,
  useSetResearchProjectStatus,
  useStaffEmployments,
} from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { dayIn } from "../m41/SessionSchedule";
import { useM49StaffName } from "../m49/StaffPicker";
import { formValue, useResearchDialog } from "./actionError";

type Status = ResearchProjectStatusInput["status"];
type Kind = "propose" | "status";
const transitions: Partial<Record<ResearchProject["status"], readonly Status[]>> = {
  proposed: ["active", "withdrawn"],
  active: ["completed", "withdrawn"],
};
const otherRoles = ["co_investigator", "researcher", "assistant"] as const;

export function ProjectActions({
  project,
  online,
  focusTarget,
}: {
  readonly project?: ResearchProject;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const me = useMe();
  const employments = useStaffEmployments();
  const staffName = useM49StaffName();
  const propose = useProposeResearchProject();
  const setStatus = useSetResearchProjectStatus();
  const action = useResearchDialog<Kind>(online, focusTarget);
  const clientId = useRef("");
  const [next, setNext] = useState<Status>("active");
  const [members, setMembers] = useState(0);
  const choices = project ? (transitions[project.status] ?? []) : [];
  const today = dayIn(timeZone, new Date());
  const own = (me.data?.roleProfiles ?? []).filter(
    (profile) =>
      profile.kind === "staff" &&
      profile.status === "active" &&
      profile.effectiveFrom <= today &&
      (profile.effectiveTo === null || profile.effectiveTo >= today),
  );
  const eligible = (employments.isError ? [] : (employments.data?.items ?? [])).filter(
    (employment) =>
      (employment.status === "active" || employment.status === "on_notice") &&
      employment.startDate <= today &&
      (employment.endDate === null || employment.endDate >= today),
  );
  const staffIds = [
    ...new Set([
      ...own.map(({ id }) => id),
      ...eligible.map(({ staffProfileId }) => staffProfileId),
    ]),
  ];
  const options = [
    { value: "", label: t("common.selectOption") },
    ...staffIds.map((value, index) => ({ value, label: staffName(value, index) })),
  ];
  const blocked = !online || action.busy;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (field: string) => formValue(data, field);
    if (action.kind === "propose") {
      const team = [
        { staffProfileId: value("principal"), role: "principal_investigator" },
        ...Array.from({ length: members }, (_, index) => ({
          staffProfileId: value(`staff${index}`),
          role: value(`role${index}`),
        })).filter(({ staffProfileId }) => staffProfileId !== ""),
      ];
      const parsed = ResearchProjectInputSchema.safeParse({
        clientId: clientId.current,
        code: value("code"),
        title: value("title"),
        summary: value("summary") || null,
        startOn: value("startOn"),
        endOn: value("endOn") || null,
        team,
        learnerIds: [],
      });
      if (
        !parsed.success ||
        team.some(({ staffProfileId }) => !staffIds.includes(staffProfileId))
      ) {
        action.setError("m71.project.invalid");
        return;
      }
      void action.save(() => propose.mutateAsync(parsed.data), "m71.project.proposed");
    } else if (action.kind === "status" && project && choices.includes(next)) {
      const endOn = next === "completed" ? value("endOn") || null : null;
      const parsed = ResearchProjectStatusInputSchema.safeParse({ status: next, endOn });
      if (!parsed.success || (endOn !== null && endOn < project.startOn)) {
        action.setError("m71.project.statusInvalid");
        return;
      }
      void action.save(
        () => setStatus.mutateAsync({ projectId: project.id, input: parsed.data }),
        "m71.project.statusSaved",
      );
    }
  }

  const title = t(project ? "m71.project.changeStatus" : "m71.project.propose");
  return (
    <div className="space-y-2">
      {(!project || choices.length > 0) && (
        <Button
          className="min-h-11"
          disabled={blocked}
          aria-describedby={online ? undefined : "m71-offline"}
          onClick={(event) => {
            if (project) {
              setNext(choices[0] ?? "active");
            } else {
              clientId.current = globalThis.crypto.randomUUID();
              setMembers(0);
            }
            action.open(project ? "status" : "propose", event.currentTarget);
          }}
        >
          {title}
        </Button>
      )}
      <div role="status" aria-live="polite">
        {action.status && t(action.status)}
      </div>
      <Modal
        open={action.kind !== null}
        onOpenChange={(open) => !open && action.close()}
        title={title}
        description={action.kind === "status" ? t("m71.project.statusConfirm") : undefined}
      >
        <form className="space-y-3" noValidate onSubmit={submit}>
          <fieldset className="min-w-0 space-y-3" disabled={blocked}>
            {action.kind === "propose" && (
              <>
                <Input
                  className="min-h-11"
                  name="code"
                  label={t("m71.project.code")}
                  required
                  maxLength={32}
                />
                <Input
                  className="min-h-11"
                  name="title"
                  label={t("m71.project.titleField")}
                  required
                  maxLength={300}
                />
                <Textarea name="summary" label={t("m71.project.summary")} maxLength={2000} />
                <Input
                  className="min-h-11"
                  name="startOn"
                  label={t("m71.project.start")}
                  type="date"
                  required
                />
                <Input className="min-h-11" name="endOn" label={t("m71.project.end")} type="date" />
                <Select
                  className="min-h-11"
                  name="principal"
                  label={t("m71.teamRole.principalInvestigator")}
                  options={options}
                  required
                />
                {Array.from({ length: members }, (_, index) => (
                  <div
                    key={index}
                    className="space-y-2 rounded-lg border border-border-default p-2"
                  >
                    <Select
                      className="min-h-11"
                      name={`staff${index}`}
                      label={t("m71.project.teamMember", { number: index + 1 })}
                      options={options}
                    />
                    <Select
                      className="min-h-11"
                      name={`role${index}`}
                      label={t("m71.project.role")}
                      options={otherRoles.map((value) => ({
                        value,
                        label: t(`m71.teamRole.${camel(value)}`),
                      }))}
                    />
                  </div>
                ))}
                {members < 29 && (
                  <Button
                    className="min-h-11"
                    type="button"
                    variant="secondary"
                    onClick={() => setMembers(members + 1)}
                  >
                    {t("m71.project.addMember")}
                  </Button>
                )}
              </>
            )}
            {action.kind === "status" && (
              <>
                <Select
                  className="min-h-11"
                  name="status"
                  label={t("m71.project.nextStatus")}
                  value={next}
                  onChange={(event) => {
                    const chosen = choices.find((choice) => choice === event.target.value);
                    if (chosen) setNext(chosen);
                  }}
                  options={choices.map((value) => ({
                    value,
                    label: t(`m71.projectStatus.${camel(value)}`),
                  }))}
                />
                {next === "completed" && (
                  <Input
                    className="min-h-11"
                    name="endOn"
                    label={t("m71.project.end")}
                    type="date"
                    required
                  />
                )}
              </>
            )}
            <Button className="min-h-11" type="submit">
              {t(action.kind === "status" ? "m71.action.confirm" : "common.save")}
            </Button>
          </fieldset>
          {!online && <p role="status">{t("m71.action.offline")}</p>}
          {action.error && <p role="alert">{t(action.error)}</p>}
          <Button
            className="min-h-11"
            type="button"
            variant="secondary"
            disabled={action.busy}
            onClick={action.close}
          >
            {t("common.cancel")}
          </Button>
        </form>
      </Modal>
    </div>
  );
}
