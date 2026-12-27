import {
  CameraRecorderChangeInputSchema,
  CameraRecorderInputSchema,
  type CameraPlaces,
  type CameraRecorder,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAddCameraRecorder, useChangeCameraRecorder } from "@nexus/services";
import { Input, Select, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

const PROTOCOLS = [
  { value: "onvif", label: "ONVIF" },
  { value: "rtsp", label: "RTSP" },
] as const;
const NO_ACCESS = { address: "", port: "80", username: "", password: "", videoPath: "" };
const VIDEO_PATH = { example: "/stream/{channel}", mark: "{channel}" };
/** The usual port of each connection; the school can type another one. */
const USUAL_PORT: Readonly<Record<string, string>> = { onvif: "80", rtsp: "554" };
type AccessForm = typeof NO_ACCESS;
const accessOf = ({ videoPath, ...form }: AccessForm, protocol: string) => ({
  ...form,
  address: form.address.trim(),
  port: Number(form.port),
  ...(protocol === "rtsp" && videoPath.trim() !== "" ? { videoPath: videoPath.trim() } : {}),
});

export const formBox = "max-h-[45vh] space-y-3 overflow-y-auto p-1 sm:max-h-[60vh]";

function AccessFields({
  value,
  protocol,
  onChange,
}: {
  readonly value: AccessForm;
  readonly protocol: string;
  readonly onChange: (next: AccessForm) => void;
}) {
  const t = useText();
  const field = (key: keyof AccessForm) => ({
    className: "min-h-11",
    dir: "ltr" as const,
    autoComplete: "off",
    value: value[key],
    onChange: (event: { target: { value: string } }) =>
      onChange({ ...value, [key]: event.target.value }),
  });
  return (
    <>
      <Input
        label={t("m92.recorder.address")}
        description={t("m92.recorder.addressHelp")}
        maxLength={15}
        {...field("address")}
      />
      <Input label={t("m92.recorder.port")} inputMode="numeric" maxLength={5} {...field("port")} />
      <Input label={t("m92.recorder.username")} maxLength={100} {...field("username")} />
      <Input
        label={t("m92.recorder.password")}
        type="password"
        maxLength={200}
        {...field("password")}
        autoComplete="new-password"
      />
      {protocol === "rtsp" && (
        <Input
          label={t("m92.recorder.videoPath")}
          description={t("m92.recorder.videoPathHelp", VIDEO_PATH)}
          maxLength={200}
          {...field("videoPath")}
        />
      )}
    </>
  );
}

export function AddRecorder({ campuses }: { readonly campuses: CameraPlaces["campuses"] }) {
  const t = useText();
  const action = useOnlineAction();
  const add = useAddCameraRecorder();
  const empty = {
    campusId: campuses.length === 1 ? campuses[0]!.id : "",
    name: "",
    protocol: "onvif",
  };
  const [form, setForm] = useState(empty);
  const [access, setAccess] = useState(NO_ACCESS);
  const input = CameraRecorderInputSchema.safeParse({
    ...form,
    access: accessOf(access, form.protocol),
  }).data;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m92.recorder.add")}
        title={t("m92.recorder.add")}
        description={t("m92.recorder.addBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => {
          setForm(empty);
          setAccess(NO_ACCESS);
        }}
        onConfirm={async () => {
          if (input === undefined) return false;
          const saved = await action.run(() => add.mutateAsync(input), "m92.recorder.added");
          if (saved) setAccess(NO_ACCESS);
          return saved;
        }}
      >
        <div className={formBox}>
          <Input
            label={t("m92.list.name")}
            className="min-h-11"
            maxLength={100}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Select
            label={t("m92.recorder.campus")}
            options={[
              { value: "", label: t("m92.recorder.chooseCampus") },
              ...campuses.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            value={form.campusId}
            onChange={(event) => setForm({ ...form, campusId: event.target.value })}
          />
          <Select
            label={t("m92.recorder.protocol")}
            options={[...PROTOCOLS]}
            value={form.protocol}
            onChange={(event) => {
              const protocol = event.target.value;
              if (access.port === USUAL_PORT[form.protocol])
                setAccess({ ...access, port: USUAL_PORT[protocol]! });
              setForm({ ...form, protocol });
            }}
          />
          <AccessFields value={access} protocol={form.protocol} onChange={setAccess} />
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}

export function ChangeRecorder({ recorder }: { readonly recorder: CameraRecorder }) {
  const t = useText();
  const action = useOnlineAction();
  const change = useChangeCameraRecorder();
  const now = { name: recorder.name, active: recorder.active };
  const [form, setForm] = useState(now);
  const [replace, setReplace] = useState(false);
  const [access, setAccess] = useState(NO_ACCESS);
  const input = CameraRecorderChangeInputSchema.safeParse({
    ...form,
    access: replace ? accessOf(access, recorder.protocol) : null,
  }).data;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m92.recorder.change")}
        confirmLabel={t("common.save")}
        title={t("m92.recorder.changeTitle", { name: recorder.name })}
        description={t("m92.recorder.changeBody")}
        ready={input !== undefined}
        keepOnFailure
        onOpen={() => {
          setForm(now);
          setReplace(!recorder.accessSaved);
          setAccess({ ...NO_ACCESS, port: USUAL_PORT[recorder.protocol]! });
        }}
        onConfirm={async () => {
          if (input === undefined) return false;
          const saved = await action.run(
            () => change.mutateAsync({ id: recorder.id, input }),
            "m92.list.changed",
          );
          if (saved) setAccess(NO_ACCESS);
          return saved;
        }}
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
          <Switch
            label={t("m92.recorder.replace")}
            checked={replace}
            onCheckedChange={setReplace}
          />
          {replace && (
            <AccessFields value={access} protocol={recorder.protocol} onChange={setAccess} />
          )}
          {action.result?.ok === false && <ActionResult action={action} />}
        </div>
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}
