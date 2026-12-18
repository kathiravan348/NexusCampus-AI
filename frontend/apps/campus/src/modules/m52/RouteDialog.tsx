import {
  RouteDirectionSchema,
  TransportRouteInputSchema,
  type RouteDirection,
  type TransportRoute,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddRoute, useTenant, useUpdateRoute } from "@nexus/services";
import { Button, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { isConflictError, m52ErrorKey, serverFieldPaths, useM52Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./RoutesTab";

interface DraftStop {
  readonly id: string;
  readonly name: string;
  readonly scheduledTime: string;
  readonly latitude: number;
  readonly longitude: number;
}

type FieldName = "campusId" | "code" | "name" | "stops";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const CODE_RE = /^[A-Z0-9][A-Z0-9-]{0,15}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const blankStop = (): DraftStop => ({
  id: globalThis.crypto.randomUUID(),
  name: "",
  scheduledTime: "",
  latitude: 0,
  longitude: 0,
});

function initialStops(route?: TransportRoute): DraftStop[] {
  if (!route) return [blankStop(), blankStop()];
  return [...route.stops]
    .sort((a, b) => a.order - b.order)
    .map(({ id, name, scheduledTime, latitude, longitude }) => ({
      id,
      name,
      scheduledTime,
      latitude,
      longitude,
    }));
}

function RouteForm({
  route,
  onClose,
  onSuccess,
}: {
  readonly route?: TransportRoute;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const addRoute = useAddRoute();
  const updateRoute = useUpdateRoute();

  const campuses = tenant.data?.campuses ?? [];
  const [campusId, setCampusId] = useState(route?.campusId ?? "");
  const [code, setCode] = useState(route?.code ?? "");
  const [name, setName] = useState(route?.name ?? "");
  const [direction, setDirection] = useState<RouteDirection>(route?.direction ?? "to_campus");
  const [active, setActive] = useState(route?.active ?? true);
  const [stops, setStops] = useState<DraftStop[]>(() => initialStops(route));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveCampusId = campusId || campuses[0]?.id || "";
  const busy = addRoute.isPending || updateRoute.isPending;
  const campusOptions = campuses.map((c) => ({ value: c.id, label: c.name }));
  const directionOptions = RouteDirectionSchema.options.map((v) => ({
    value: v,
    label: t(`m52.direction.${camel(v)}`),
  }));
  const clear = (f: FieldName) => (
    setFieldErrors((p) => ({ ...p, [f]: undefined })),
    setSubmitError(null)
  );
  const errProp = (f: FieldName) => (fieldErrors[f] ? { error: t(fieldErrors[f]) } : {});
  const updateStop = (id: string, patch: Partial<Pick<DraftStop, "name" | "scheduledTime">>) => (
    setStops((p) => p.map((s) => (s.id === id ? { ...s, ...patch } : s))),
    clear("stops")
  );
  const moveStop = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= stops.length) return;
    setStops((p) => {
      const next = [...p];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
    clear("stops");
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m52.action.offline");

    const errors: FieldErrors = {};
    const trimmedCode = code.trim().toUpperCase();
    if (!effectiveCampusId) errors.campusId = "m52.route.campusRequired";
    if (!CODE_RE.test(trimmedCode)) errors.code = "m52.route.codeInvalid";
    if (!name.trim()) errors.name = "m52.route.nameRequired";
    if (stops.length < 2) errors.stops = "m52.route.stopsMin";
    else if (stops.some((s) => !s.name.trim() || !TIME_RE.test(s.scheduledTime.trim()))) {
      errors.stops = "m52.route.stopsInvalid";
    } else if (
      stops.some((s, i) => i > 0 && s.scheduledTime.trim() < stops[i - 1]!.scheduledTime.trim())
    ) {
      errors.stops = "m52.route.stopsOrder";
    }
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = TransportRouteInputSchema.safeParse({
      campusId: effectiveCampusId,
      code: trimmedCode,
      name: name.trim(),
      direction,
      active,
      stops: stops.map((s, index) => ({
        id: s.id,
        name: s.name.trim(),
        order: index + 1,
        scheduledTime: s.scheduledTime.trim(),
        latitude: s.latitude,
        longitude: s.longitude,
      })),
    });
    if (!parsed.success) return setSubmitError("m52.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (route) {
        await updateRoute.mutateAsync({ routeId: route.id, input: parsed.data });
        onClose();
        onSuccess("m52.route.updated");
      } else {
        await addRoute.mutateAsync(parsed.data);
        onClose();
        onSuccess("m52.route.added");
      }
    } catch (err) {
      if (isConflictError(err)) return setSubmitError("m52.route.conflict");
      const paths = serverFieldPaths(err);
      const next: FieldErrors = {};
      if (paths.has("campusId")) next.campusId = "m52.route.campusRequired";
      if (paths.has("code")) next.code = "m52.route.codeInvalid";
      if (paths.has("name")) next.name = "m52.route.nameRequired";
      if ([...paths].some((p) => p === "stops" || p.startsWith("stops."))) {
        next.stops = "m52.route.stopsInvalid";
      }
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m52ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m52.route.campus")}
          options={campusOptions}
          value={effectiveCampusId}
          required
          className="min-h-11"
          onChange={(e) => (setCampusId(e.target.value), clear("campusId"))}
          {...errProp("campusId")}
        />
        <Input
          label={t("m52.route.code")}
          value={code}
          required
          maxLength={16}
          className="min-h-11"
          onChange={(e) => (setCode(e.target.value), clear("code"))}
          {...errProp("code")}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m52.route.name")}
          value={name}
          required
          maxLength={120}
          className="min-h-11"
          onChange={(e) => (setName(e.target.value), clear("name"))}
          {...errProp("name")}
        />
        <Select
          label={t("m52.route.direction")}
          options={directionOptions}
          value={direction}
          className="min-h-11"
          onChange={(e) => setDirection(e.target.value as RouteDirection)}
        />
      </div>
      <Switch
        label={t("m52.route.active")}
        checked={active}
        containerClassName="min-h-11 items-center"
        onCheckedChange={setActive}
      />
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m52.route.stops")}
        </legend>
        {stops.map((stop, index) => (
          <div key={stop.id} className="space-y-2 rounded-md border border-border-default p-2.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_8rem]">
              <Input
                label={`${t("m52.route.stopName")} ${index + 1}`}
                value={stop.name}
                required
                maxLength={80}
                className="min-h-11"
                onChange={(e) => updateStop(stop.id, { name: e.target.value })}
              />
              <Input
                type="time"
                label={`${t("m52.route.stopTime")} ${index + 1}`}
                value={stop.scheduledTime}
                required
                className="min-h-11"
                onChange={(e) => updateStop(stop.id, { scheduledTime: e.target.value })}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="min-h-11"
                disabled={index === 0}
                onClick={() => moveStop(index, -1)}
              >
                {t("m52.route.moveUp")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="min-h-11"
                disabled={index === stops.length - 1}
                onClick={() => moveStop(index, 1)}
              >
                {t("m52.route.moveDown")}
              </Button>
              {stops.length > 2 && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  onClick={() => (
                    setStops((prev) => prev.filter((s) => s.id !== stop.id)),
                    clear("stops")
                  )}
                >
                  {t("m52.route.removeStop")}
                </Button>
              )}
            </div>
          </div>
        ))}
        {stops.length < 60 && (
          <Button
            variant="secondary"
            className="min-h-11"
            onClick={() => (setStops((prev) => [...prev, blankStop()]), clear("stops"))}
          >
            {t("m52.route.addStop")}
          </Button>
        )}
        {fieldErrors.stops && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.stops)}
          </p>
        )}
      </fieldset>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={busy}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={busy ? t("m52.action.saving") : t("m52.route.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to add or edit a transport route with ordered stops (`m52.transport.manage`). */
export function RouteDialog({
  route,
  onNotice,
}: {
  readonly route?: TransportRoute;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  const isEdit = route !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant={isEdit ? "secondary" : "primary"} className="min-h-11" disabled={!online}>
          {t(isEdit ? "m52.route.edit.open" : "m52.route.add.open")}
        </Button>
      }
      title={t(isEdit ? "m52.route.edit.title" : "m52.route.add.title")}
      description={t(isEdit ? "m52.route.edit.description" : "m52.route.add.description")}
    >
      {open && (
        <RouteForm
          {...(route ? { route } : {})}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}
