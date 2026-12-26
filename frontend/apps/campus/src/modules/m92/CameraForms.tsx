import {
  CameraChangeInputSchema,
  CameraInputSchema,
  CameraPlaceKindSchema,
  type Camera,
  type CameraPlaceKind,
  type CameraPlaces,
  type CameraRecorder,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddCamera, useChangeCamera } from "@nexus/services";
import { Checkbox, Input, Select, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { formBox } from "./RecorderForms";

export const PLACE_KEY = {
  entrance: "m92.place.entrance",
  corridor: "m92.place.corridor",
  outdoor: "m92.place.outdoor",
  hall: "m92.place.hall",
  classroom: "m92.place.classroom",
  vehicle: "m92.place.vehicle",
} as const satisfies Readonly<Record<CameraPlaceKind, MessageKey>>;

const EMPTY = {
  name: "",
  channel: "",
  placeKind: "entrance" as CameraPlaceKind,
  placeId: "",
  noPrivateView: false,
};

/** Private places are not on offer, and whoever adds a camera confirms that it shows none (D347). */
export function AddCamera({
  recorder,
  places,
}: {
  readonly recorder: CameraRecorder;
  readonly places: CameraPlaces;
}) {
  const t = useText();
  const action = useOnlineAction();
  const add = useAddCamera();
  const [form, setForm] = useState(EMPTY);
  const input = CameraInputSchema.safeParse({
    ...form,
    recorderId: recorder.id,
    channel: Number(form.channel),
    placeId: form.placeId || null,
  }).data;
  const rooms = places.rooms.filter(
    (room) =>
      room.usable &&
      room.institutionId === recorder.institutionId &&
      (room.campusId === null || room.campusId === recorder.campusId),
  );
  const choices =
    form.placeKind === "classroom"
      ? rooms.map(({ id, name }) => ({ value: id, label: name }))
      : places.vehicles
          .filter((vehicle) => vehicle.usable)
          .map(({ id, plate }) => ({ value: id, label: plate }));
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m92.camera.add")}
        title={t("m92.camera.addTitle", { name: recorder.name })}
        description={t("m92.page.private")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined && action.run(() => add.mutateAsync(input), "m92.camera.added")
        }
      >
        <div className={formBox}>
          <Input
            label={t("m92.list.name")}
            className="min-h-11"
            maxLength={100}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Input
            label={t("m92.camera.channel")}
            className="min-h-11"
            inputMode="numeric"
            maxLength={3}
            value={form.channel}
            onChange={(event) => setForm({ ...form, channel: event.target.value })}
          />
          <Select
            label={t("m92.camera.place")}
            options={CameraPlaceKindSchema.options.map((value) => ({
              value,
              label: t(PLACE_KEY[value]),
            }))}
            value={form.placeKind}
            onChange={(event) =>
              setForm({
                ...form,
                placeKind: CameraPlaceKindSchema.parse(event.target.value),
                placeId: "",
              })
            }
          />
          {(form.placeKind === "classroom" || form.placeKind === "vehicle") && (
            <Select
              label={t(form.placeKind === "classroom" ? "m92.camera.room" : "m92.camera.vehicle")}
              options={[{ value: "", label: t("m92.camera.choose") }, ...choices]}
              value={form.placeId}
              onChange={(event) => setForm({ ...form, placeId: event.target.value })}
            />
          )}
          <Checkbox
            label={t("m92.camera.noPrivate")}
            checked={form.noPrivateView}
            onCheckedChange={(on) => setForm({ ...form, noPrivateView: on === true })}
          />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}

export function ChangeCamera({ camera }: { readonly camera: Camera }) {
  const t = useText();
  const action = useOnlineAction();
  const change = useChangeCamera();
  const now = { name: camera.name, active: camera.active };
  const [form, setForm] = useState(now);
  const input = CameraChangeInputSchema.safeParse(form).data;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m92.camera.change")}
        confirmLabel={t("common.save")}
        title={t("m92.recorder.changeTitle", { name: camera.name })}
        description={t("m92.camera.changeBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => setForm(now)}
        onConfirm={async () =>
          input !== undefined &&
          action.run(() => change.mutateAsync({ id: camera.id, input }), "m92.list.changed")
        }
      >
        <div className={formBox}>
          <Input
            label={t("m92.list.name")}
            className="min-h-11"
            maxLength={100}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Switch
            label={t("m92.list.inUse")}
            checked={form.active}
            onCheckedChange={(active) => setForm({ ...form, active })}
          />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}
