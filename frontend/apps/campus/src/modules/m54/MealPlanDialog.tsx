import {
  MealPlanInputSchema,
  MealPlanSchema,
  MealServiceSchema,
  type MealPlan,
  type MealService,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAddMealPlan,
  useLearners,
  useLocaleSettings,
  usePeople,
  useSetMealPlanStatus,
} from "@nexus/services";
import { Button, Checkbox, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  m54ErrorKey,
  parseMajorToMinor,
  serverFieldPaths,
  toggleValue,
  useM54Permission,
} from "./actionError";
import { DialogFooter, FormStatus } from "./MenusTab";

type FieldName = "learnerId" | "name" | "services" | "startsOn" | "endsOn" | "price";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;
type MealPlanStatus = MealPlan["status"];

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  learnerId: "m54.mealPlan.learnerRequired",
  name: "m54.mealPlan.nameRequired",
  services: "m54.mealPlan.servicesRequired",
  startsOn: "m54.mealPlan.startsOnRequired",
  endsOn: "m54.mealPlan.endsBeforeStarts",
  price: "m54.mealPlan.priceInvalid",
};

function mapPaths(paths: Iterable<string>): FieldErrors {
  const next: FieldErrors = {};
  for (const path of paths) {
    if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
  }
  return next;
}

function MealPlanForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const localeSettings = useLocaleSettings();
  const canReadLearners = useM54Permission("m13.learner.read");
  const learners = useLearners();
  const people = usePeople();
  const addPlan = useAddMealPlan();
  const currency = localeSettings.data?.currency ?? "USD";

  const [learnerId, setLearnerId] = useState("");
  const [name, setName] = useState("");
  const [services, setServices] = useState<MealService[]>(["lunch"]);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [priceText, setPriceText] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const learnerOptions = useMemo(() => {
    if (!canReadLearners) return [];
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
    }));
  }, [canReadLearners, learners.data, people.data, t]);

  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";
  const clear = (field: FieldName) => (
    setFieldErrors((p) => ({ ...p, [field]: undefined })),
    setSubmitError(null)
  );
  const errProp = (f: FieldName) => (fieldErrors[f] ? { error: t(fieldErrors[f]) } : {});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m54.action.offline");

    const errors: FieldErrors = {};
    if (!effectiveLearnerId) errors.learnerId = "m54.mealPlan.learnerRequired";
    if (!name.trim()) errors.name = "m54.mealPlan.nameRequired";
    if (services.length === 0) errors.services = "m54.mealPlan.servicesRequired";
    if (!startsOn) errors.startsOn = "m54.mealPlan.startsOnRequired";
    if (!endsOn) errors.endsOn = "m54.mealPlan.endsOnRequired";
    else if (startsOn && endsOn < startsOn) errors.endsOn = "m54.mealPlan.endsBeforeStarts";
    const price = parseMajorToMinor(priceText, currency);
    if (price === null) errors.price = "m54.mealPlan.priceInvalid";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = MealPlanInputSchema.safeParse({
      learnerId: effectiveLearnerId,
      name: name.trim(),
      services,
      startsOn,
      endsOn,
      price: price!,
      currency,
    });
    if (!parsed.success) {
      const mapped = mapPaths(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      setFieldErrors(mapped);
      setSubmitError(Object.keys(mapped).length > 0 ? null : "m54.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await addPlan.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const mapped = mapPaths(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        setSubmitError(null);
      } else {
        setSubmitError(m54ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m54.mealPlan.learner")}
        placeholder={t("m54.mealPlan.learnerPlaceholder")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => (setLearnerId(e.target.value), clear("learnerId"))}
        {...errProp("learnerId")}
      />
      <Input
        label={t("m54.mealPlan.name")}
        value={name}
        required
        maxLength={80}
        className="min-h-11"
        onChange={(e) => (setName(e.target.value), clear("name"))}
        {...errProp("name")}
      />
      <fieldset className="space-y-2">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m54.mealPlan.servicesField")}
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {MealServiceSchema.options.map((service) => (
            <Checkbox
              key={service}
              label={t(`m54.service.${camel(service)}`)}
              checked={services.includes(service)}
              containerClassName="min-h-11 items-center"
              onCheckedChange={(checked) => {
                setServices((prev) => toggleValue(prev, service, checked === true));
                clear("services");
              }}
            />
          ))}
        </div>
        {fieldErrors.services && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.services)}
          </p>
        )}
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m54.mealPlan.startsOn")}
          value={startsOn}
          required
          className="min-h-11"
          onChange={(e) => (setStartsOn(e.target.value), clear("startsOn"), clear("endsOn"))}
          {...errProp("startsOn")}
        />
        <Input
          type="date"
          label={t("m54.mealPlan.endsOn")}
          value={endsOn}
          required
          className="min-h-11"
          onChange={(e) => (setEndsOn(e.target.value), clear("endsOn"))}
          {...errProp("endsOn")}
        />
      </div>
      <Input
        label={t("m54.mealPlan.price", { currency })}
        inputMode="decimal"
        value={priceText}
        required
        className="min-h-11"
        onChange={(e) => (setPriceText(e.target.value), clear("price"))}
        {...errProp("price")}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addPlan.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={addPlan.isPending ? t("m54.action.saving") : t("m54.mealPlan.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only modal to add a meal plan (`m54.menu.manage`). */
export function MealPlanDialog({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const online = useOnline();
  const canManage = useM54Permission("m54.menu.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={!online}>
            {t("m54.mealPlan.add.open")}
          </Button>
        }
        title={t("m54.mealPlan.add.title")}
        description={t("m54.mealPlan.add.description")}
      >
        {open && (
          <MealPlanForm
            onClose={() => setOpen(false)}
            onSuccess={() => onNotice("m54.mealPlan.added")}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m54.action.offline")}</p>}
    </div>
  );
}

/** Online-only meal plan status selector (`m54.menu.manage`). */
export function MealPlanStatusSelect({
  plan,
  onNotice,
}: {
  readonly plan: MealPlan;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM54Permission("m54.menu.manage");
  const setStatus = useSetMealPlanStatus();
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage) return null;

  const options = MealPlanSchema.shape.status.options.map((value) => ({
    value,
    label: t(`m54.mealPlan.status.${camel(value)}`),
  }));

  async function handleChange(nextStatus: MealPlanStatus) {
    if (nextStatus === plan.status) return;
    if (!online) return setError("m54.action.offline");
    setError(null);
    try {
      await setStatus.mutateAsync({ mealPlanId: plan.id, input: { status: nextStatus } });
      onNotice("m54.mealPlan.statusUpdated");
    } catch (err) {
      setError(m54ErrorKey(err));
    }
  }

  return (
    <div className="space-y-1 pt-1">
      <Select
        label={t("m54.mealPlan.statusLabel")}
        options={options}
        value={plan.status}
        disabled={!online || setStatus.isPending}
        className="min-h-11"
        onChange={(e) => void handleChange(e.target.value as MealPlanStatus)}
      />
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
