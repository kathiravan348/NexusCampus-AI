import {
  VisitorKindSchema,
  VisitorPassCreateInputSchema,
  type VisitorKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateVisitorPass, useTenant } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { facilityUtc } from "../m59/facilityWrite";
import { DialogFooter, m60ErrorKey, serverFieldPaths, useM60Permission } from "./PassesTab";

type FieldName =
  | "campusId"
  | "visitorName"
  | "visitorPhone"
  | "organisation"
  | "purpose"
  | "expectedFrom"
  | "expectedTo";

type FieldErrors = Partial<Record<FieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<FieldName, MessageKey>> = {
  campusId: "m60.pass.create.campusRequired",
  visitorName: "m60.pass.create.nameRequired",
  visitorPhone: "m60.pass.create.phoneInvalid",
  organisation: "m60.pass.create.organisationTooLong",
  purpose: "m60.pass.create.purposeRequired",
  expectedFrom: "m60.pass.create.expectedFromRequired",
  expectedTo: "m60.pass.create.expectedToInvalid",
};

function mapIssues(paths: Iterable<string>): FieldErrors {
  const next: FieldErrors = {};
  for (const path of paths) {
    if (path in FIELD_KEYS) next[path as FieldName] = FIELD_KEYS[path as FieldName];
  }
  return next;
}

function PassCreateForm({
  onClose,
  onSuccess,
}: {
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const tenant = useTenant();
  const createPass = useCreateVisitorPass();
  const campuses = tenant.data?.campuses ?? [];

  const [campusId, setCampusId] = useState("");
  const [visitorName, setVisitorName] = useState("");
  const [visitorPhone, setVisitorPhone] = useState("");
  const [organisation, setOrganisation] = useState("");
  const [kind, setKind] = useState<VisitorKind>("guest");
  const [purpose, setPurpose] = useState("");
  const [expectedFrom, setExpectedFrom] = useState("");
  const [expectedTo, setExpectedTo] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveCampusId = campusId || campuses[0]?.id || "";
  const campusOptions = campuses.map((c) => ({ value: c.id, label: c.name }));
  const kindOptions = VisitorKindSchema.options.map((value) => ({
    value,
    label: t(`m60.pass.kind.${camel(value)}`),
  }));
  const clear = (name: FieldName) => {
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
    setSubmitError(null);
  };
  const errProp = (name: FieldName) => (fieldErrors[name] ? { error: t(fieldErrors[name]) } : {});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m60.action.offline");

    const errors: FieldErrors = {};
    const fromUtc = facilityUtc(expectedFrom, timeZone);
    const toUtc = facilityUtc(expectedTo, timeZone);
    if (!effectiveCampusId) errors.campusId = "m60.pass.create.campusRequired";
    if (!visitorName.trim()) errors.visitorName = "m60.pass.create.nameRequired";
    if (!purpose.trim()) errors.purpose = "m60.pass.create.purposeRequired";
    if (!fromUtc) errors.expectedFrom = "m60.pass.create.expectedFromRequired";
    if (!toUtc) errors.expectedTo = "m60.pass.create.expectedToRequired";
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = VisitorPassCreateInputSchema.safeParse({
      campusId: effectiveCampusId,
      visitorName: visitorName.trim(),
      visitorPhone: visitorPhone.trim() || null,
      organisation: organisation.trim() || null,
      kind,
      purpose: purpose.trim(),
      hostStaffProfileId: null,
      expectedFrom: fromUtc,
      expectedTo: toUtc,
    });
    if (!parsed.success) {
      const mapped = mapIssues(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      setFieldErrors(mapped);
      setSubmitError(Object.keys(mapped).length > 0 ? null : "m60.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      await createPass.mutateAsync(parsed.data);
      onClose();
      onSuccess();
    } catch (err) {
      const mapped = mapIssues(serverFieldPaths(err));
      if (Object.keys(mapped).length > 0) {
        setFieldErrors(mapped);
        setSubmitError(null);
      } else {
        setSubmitError(m60ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m60.pass.create.campus")}
        placeholder={t("m60.pass.create.campusPlaceholder")}
        options={campusOptions}
        value={effectiveCampusId}
        required
        className="min-h-11"
        onChange={(e) => {
          setCampusId(e.target.value);
          clear("campusId");
        }}
        {...errProp("campusId")}
      />
      <Input
        label={t("m60.pass.create.name")}
        value={visitorName}
        required
        className="min-h-11"
        onChange={(e) => {
          setVisitorName(e.target.value);
          clear("visitorName");
        }}
        {...errProp("visitorName")}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="tel"
          label={t("m60.pass.create.phone")}
          description={t("m60.pass.create.phoneHint")}
          value={visitorPhone}
          className="min-h-11"
          onChange={(e) => {
            setVisitorPhone(e.target.value);
            clear("visitorPhone");
          }}
          {...errProp("visitorPhone")}
        />
        <Input
          label={t("m60.pass.create.organisation")}
          description={t("m60.pass.create.organisationHint")}
          value={organisation}
          maxLength={100}
          className="min-h-11"
          onChange={(e) => {
            setOrganisation(e.target.value);
            clear("organisation");
          }}
          {...errProp("organisation")}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m60.pass.create.kind")}
          options={kindOptions}
          value={kind}
          className="min-h-11"
          onChange={(e) => setKind(e.target.value as VisitorKind)}
        />
        <Input
          label={t("m60.pass.create.purpose")}
          value={purpose}
          required
          maxLength={200}
          className="min-h-11"
          onChange={(e) => {
            setPurpose(e.target.value);
            clear("purpose");
          }}
          {...errProp("purpose")}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m60.pass.create.expectedFrom")}
          value={expectedFrom}
          required
          className="min-h-11"
          onChange={(e) => {
            setExpectedFrom(e.target.value);
            clear("expectedFrom");
            clear("expectedTo");
          }}
          {...errProp("expectedFrom")}
        />
        <Input
          type="datetime-local"
          label={t("m60.pass.create.expectedTo")}
          value={expectedTo}
          required
          className="min-h-11"
          onChange={(e) => {
            setExpectedTo(e.target.value);
            clear("expectedTo");
          }}
          {...errProp("expectedTo")}
        />
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m60.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <DialogFooter
        busy={createPass.isPending}
        online={online}
        cancelLabel={t("common.cancel")}
        submitLabel={createPass.isPending ? t("m60.action.saving") : t("m60.pass.create.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only visitor pre-registration modal (`m60.visitor.manage`). */
export function PassCreateDialog({ onNotice }: { readonly onNotice: (key: MessageKey) => void }) {
  const t = useText();
  const online = useOnline();
  const canManage = useM60Permission("m60.visitor.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={!online}>
            {t("m60.pass.create.open")}
          </Button>
        }
        title={t("m60.pass.create.title")}
        description={t("m60.pass.create.description")}
      >
        {open && (
          <PassCreateForm
            onClose={() => setOpen(false)}
            onSuccess={() => onNotice("m60.pass.created")}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m60.action.offline")}</p>}
    </div>
  );
}
