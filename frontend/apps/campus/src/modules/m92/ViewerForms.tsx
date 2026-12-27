import {
  CameraClassroomRuleInputSchema,
  CameraViewerInputSchema,
  type CameraViewerChoices,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useChooseCameraViewer, useOpenClassrooms } from "@nexus/services";
import { Checkbox, Input, Select, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";
import { formBox } from "./RecorderForms";

/** ISO order, Monday first. */
export const WEEKDAY_KEY = [
  "m01.weekday.mon",
  "m01.weekday.tue",
  "m01.weekday.wed",
  "m01.weekday.thu",
  "m01.weekday.fri",
  "m01.weekday.sat",
  "m01.weekday.sun",
] as const satisfies readonly MessageKey[];

type School = CameraViewerChoices["institutions"][number];
const CLOSED = { basis: "", rulesChecked: false, peopleTold: false };

/** Two confirmations and a written basis; the server keeps the name of the person (D349). */
export function OpenClassrooms({
  action,
  school,
}: {
  readonly action: OnlineAction;
  readonly school: School;
}) {
  const t = useText();
  const open = useOpenClassrooms();
  const [form, setForm] = useState(CLOSED);
  const input = CameraClassroomRuleInputSchema.safeParse({
    ...form,
    institutionId: school.id,
  }).data;
  return (
    <ConfirmButton
      action={action}
      label={t("m92.classroom.unlock")}
      title={t("m92.classroom.unlockTitle", { name: school.name })}
      description={t("m92.classroom.unlockBody")}
      ready={input !== undefined}
      keepOnFailure
      onOpen={() => setForm(CLOSED)}
      onConfirm={async () =>
        input !== undefined && action.run(() => open.mutateAsync(input), "m92.classroom.unlockDone")
      }
    >
      <div className={formBox}>
        <Textarea
          label={t("m92.classroom.basis")}
          description={t("m92.classroom.basisHint")}
          maxLength={500}
          value={form.basis}
          onChange={(event) => setForm({ ...form, basis: event.target.value })}
        />
        <Checkbox
          label={t("m92.classroom.rulesChecked")}
          checked={form.rulesChecked}
          onCheckedChange={(on) => setForm({ ...form, rulesChecked: on === true })}
        />
        <Checkbox
          label={t("m92.classroom.peopleTold")}
          checked={form.peopleTold}
          onCheckedChange={(on) => setForm({ ...form, peopleTold: on === true })}
        />
        {action.result?.ok === false && <ActionResult action={action} />}
      </div>
    </ConfirmButton>
  );
}

const toggled = <T,>(values: readonly T[], value: T, on: boolean): T[] =>
  on ? [...values, value] : values.filter((item) => item !== value);

/** Offers only people whose roles allow it, and only cameras that this person may watch. */
export function ChooseViewer({ choices }: { readonly choices: CameraViewerChoices }) {
  const t = useText();
  const action = useOnlineAction();
  const choose = useChooseCameraViewer();
  const empty = {
    campusId: choices.campuses.length === 1 ? choices.campuses[0]!.id : "",
    staffProfileId: "",
    cameraIds: [] as string[],
    weekdays: [1, 2, 3, 4, 5],
    startTime: "",
    endTime: "",
    from: "",
    to: "",
  };
  const [form, setForm] = useState(empty);
  const { campusId, ...values } = form;
  const input = CameraViewerInputSchema.safeParse(values).data;
  const campus = choices.campuses.find((row) => row.id === campusId);
  const school = choices.institutions.find((row) => row.id === campus?.institutionId);
  const people = choices.people.filter((row) => campus && row.campusIds.includes(campus.id));
  const person = people.find((row) => row.staffProfileId === form.staffProfileId);
  const here = choices.cameras.filter((row) => row.active && row.campusId === campusId);
  const rooms = here.some((row) => row.placeKind === "classroom");
  const mayRooms = person?.classroomCampusIds.some((id) => id === campusId) ?? false;
  const cameras = person
    ? here.filter((row) => row.placeKind !== "classroom" || (mayRooms && Boolean(school?.rule)))
    : [];
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m92.viewer.choose")}
        title={t("m92.viewer.choose")}
        description={t("m92.viewer.chooseBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(empty)}
        onConfirm={async () =>
          input !== undefined &&
          action.run(() => choose.mutateAsync(input), "m92.viewer.chooseDone")
        }
      >
        <div className={formBox}>
          <Select
            label={t("m92.recorder.campus")}
            options={[
              { value: "", label: t("m92.camera.choose") },
              ...choices.campuses.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            value={campusId}
            onChange={(event) =>
              setForm({ ...form, campusId: event.target.value, staffProfileId: "", cameraIds: [] })
            }
          />
          <Select
            label={t("m92.viewer.person")}
            description={t("m92.viewer.personHint")}
            options={[
              { value: "", label: t("m92.camera.choose") },
              ...people.map(({ staffProfileId, name }) => ({ value: staffProfileId, label: name })),
            ]}
            value={form.staffProfileId}
            onChange={(event) =>
              setForm({ ...form, staffProfileId: event.target.value, cameraIds: [] })
            }
          />
          {person && (
            <fieldset className="space-y-2">
              <legend className="font-medium">{t("m92.viewer.cameras")}</legend>
              {cameras.length === 0 && <p>{t("m92.viewer.noCameras")}</p>}
              {cameras.map((camera) => (
                <Checkbox
                  key={camera.id}
                  label={camera.name}
                  checked={form.cameraIds.includes(camera.id)}
                  onCheckedChange={(on) =>
                    setForm({
                      ...form,
                      cameraIds: toggled(form.cameraIds, camera.id, on === true),
                    })
                  }
                />
              ))}
              {rooms && !(mayRooms && school?.rule) && (
                <p className="text-body-sm text-text-secondary">
                  {t(school?.rule ? "m92.viewer.notForRooms" : "m92.classroom.lockedBody")}
                </p>
              )}
            </fieldset>
          )}
          <fieldset className="space-y-2">
            <legend className="font-medium">{t("m92.viewer.weekdays")}</legend>
            {WEEKDAY_KEY.map((key, index) => (
              <Checkbox
                key={key}
                label={t(key)}
                checked={form.weekdays.includes(index + 1)}
                onCheckedChange={(on) =>
                  setForm({ ...form, weekdays: toggled(form.weekdays, index + 1, on === true) })
                }
              />
            ))}
          </fieldset>
          {(["startTime", "endTime", "from", "to"] as const).map((name) => (
            <Input
              key={name}
              type={name === "startTime" || name === "endTime" ? "time" : "date"}
              label={t(`m92.viewer.${name}`)}
              description={name === "to" ? t("m92.viewer.toHint") : undefined}
              className="min-h-11"
              value={form[name]}
              onChange={(event) => setForm({ ...form, [name]: event.target.value })}
            />
          ))}
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}
