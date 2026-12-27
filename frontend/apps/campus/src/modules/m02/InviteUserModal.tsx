import type { ScopeKind } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { ApiRequestError, useInviteUser, useRoles, useTenant } from "@nexus/services";
import { Button, Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useRuntime } from "../../app/TenantRuntime";
import { applyServerErrors } from "../m01/formErrors";
import {
  pickableKinds,
  saveFailedKey,
  SCOPE_KEY,
  scopeOf,
  scopeTargets,
  todayIn,
} from "./accessShared";
import {
  isComplete,
  StaffPlaceFields,
  staffProfileOf,
  startPlace,
  type StaffPlace,
} from "./StaffPlaceFields";
import { PersonField } from "../../app/PersonField";

interface FormValues {
  legalName: string;
  email: string;
  roleId: string;
  scopeKind: string;
  targetId: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMPTY: FormValues = { legalName: "", email: "", roleId: "", scopeKind: "", targetId: "" };

export interface InviteUserModalProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly online: boolean;
}

/** Invite a person by name and email with their first role in a scope (M02). */
export function InviteUserModal({ open, onOpenChange, online }: InviteUserModalProps) {
  const t = useText();
  const toast = useToast();
  const roles = useRoles();
  const tenant = useTenant();
  const invite = useInviteUser();
  const [selected, setSelected] = useState("");
  const { timeZone } = useRuntime();
  const [isStaff, setIsStaff] = useState(true);
  const [editedPlace, setEditedPlace] = useState<StaffPlace | null>(null);
  const { register, handleSubmit, reset, setError, watch, setValue, formState } =
    useForm<FormValues>({ defaultValues: EMPTY });
  const { errors } = formState;

  useEffect(() => {
    if (!open) return;
    reset(EMPTY);
    setSelected("");
    setIsStaff(true);
    setEditedPlace(null);
  }, [open, reset]);

  const role = roles.data?.items.find((r) => r.id === watch("roleId"));
  const family = role?.system && ["guardian", "learner"].includes(role.name.toLowerCase());
  const kindOfPerson = role?.name.toLowerCase() === "learner" ? "learner" : "guardian";
  const kinds = role ? pickableKinds(role.allowedScopeKinds, tenant.data) : [];
  const kind = watch("scopeKind") as ScopeKind | "";
  const targets = kind ? scopeTargets(kind, tenant.data) : [];
  // A guardian's or learner's role covers only their own records: it is never a staff role.
  const staffRole = role?.allowedScopeKinds.some((k) => k !== "own") ?? false;
  const place = editedPlace ?? startPlace(tenant.data, todayIn(timeZone), watch("targetId"));
  const required = { required: t("common.required") };

  const onSubmit = handleSubmit(async (values) => {
    if (staffRole && isStaff && !isComplete(place)) return;
    if (family && !selected) return;
    try {
      const { invitationSent } = await invite.mutateAsync({
        ...(family ? { personId: selected } : {}),
        legalName: values.legalName,
        email: values.email,
        roleId: values.roleId,
        scope: scopeOf(values.scopeKind as ScopeKind, values.targetId),
        staffProfile: staffRole && isStaff ? staffProfileOf(place) : null,
      });
      toast.show(
        invitationSent
          ? { tone: "success", title: t("m02.invite.sent") }
          : {
              tone: "warning",
              title: t("m02.invite.notSentTitle"),
              description: t("m02.invite.notSentBody"),
            },
      );
      onOpenChange(false);
    } catch (error) {
      if (
        family &&
        error instanceof ApiRequestError &&
        error.status < 500 &&
        error.error.details?.[0]?.path !== "email"
      ) {
        toast.show({ tone: "danger", title: t("m02.invite.recordRefused") });
      } else if (error instanceof ApiRequestError && error.error.code === "conflict") {
        setError("email", { type: "server", message: t("m02.invite.duplicate") });
      } else if (
        staffRole &&
        isStaff &&
        error instanceof ApiRequestError &&
        error.error.code === "not_found"
      ) {
        toast.show({ tone: "danger", title: t("m02.staff.placeRefused") });
      } else if (!applyServerErrors(error, setError)) {
        toast.show({ tone: "danger", title: t(saveFailedKey(error)) });
      }
    }
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t("m02.invite.title")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            type="submit"
            form="invite-form"
            loading={invite.isPending}
            disabled={!online || !!(family && !selected)}
          >
            {t("m02.invite.submit")}
          </Button>
        </>
      }
    >
      <form id="invite-form" onSubmit={(e) => void onSubmit(e)} noValidate className="space-y-4">
        {family && (
          <>
            <PersonField
              required
              label={t("m02.invite.record")}
              placeholder={t("m02.invite.pick")}
              filter={{ kind: kindOfPerson }}
              accept={(p) =>
                Boolean(p.email) &&
                p.retentionState === "active" &&
                (!p.isMinor || kindOfPerson === "learner")
              }
              value={selected}
              onChange={(id, p) => {
                setSelected(id);
                setValue("legalName", p?.legalName ?? "", { shouldValidate: true });
                setValue("email", p?.email ?? "", { shouldValidate: true });
              }}
            />
            <p className="text-body-sm text-text-secondary">{t("m02.invite.recordHint")}</p>
          </>
        )}
        <Input
          readOnly={!!family}
          label={t("m02.invite.legalName")}
          required
          error={errors.legalName?.message}
          {...register("legalName", {
            ...required,
            validate: (v) => v.trim().length > 0 || t("common.required"),
          })}
        />
        <Input
          type="email"
          readOnly={!!family}
          label={t("m02.invite.email")}
          required
          error={errors.email?.message}
          {...register("email", {
            ...required,
            pattern: { value: EMAIL, message: t("m02.invite.emailInvalid") },
          })}
        />
        <Select
          label={t("m02.invite.role")}
          required
          placeholder={t("m02.invite.pick")}
          options={(roles.data?.items ?? []).map((r) => ({ value: r.id, label: r.name }))}
          error={errors.roleId?.message}
          {...register("roleId", {
            ...required,
            onChange: () => {
              setSelected("");
              if (family) {
                setValue("legalName", "");
                setValue("email", "");
              }
              setValue("scopeKind", "");
              setValue("targetId", "");
            },
          })}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={t("m02.invite.scopeKind")}
            required
            placeholder={t("m02.invite.pick")}
            disabled={!role}
            options={kinds.map((k) => ({ value: k, label: t(SCOPE_KEY[k]) }))}
            error={errors.scopeKind?.message}
            {...register("scopeKind", { ...required, onChange: () => setValue("targetId", "") })}
          />
          {kind !== "own" && (
            <Select
              label={t("m02.invite.scopeTarget")}
              required
              placeholder={t("m02.invite.pick")}
              disabled={!kind}
              options={targets}
              error={errors.targetId?.message}
              {...register("targetId", {
                validate: (v) => v !== "" || t("common.required"),
              })}
            />
          )}
        </div>
        {staffRole && (
          <Checkbox
            label={t("m02.staff.worksHere")}
            description={t("m02.staff.worksHereHint")}
            checked={isStaff}
            onCheckedChange={(checked) => setIsStaff(checked === true)}
          />
        )}
        {staffRole && isStaff && (
          <StaffPlaceFields
            tenant={tenant.data}
            value={place}
            onChange={setEditedPlace}
            showErrors={formState.isSubmitted}
          />
        )}
      </form>
    </Modal>
  );
}
