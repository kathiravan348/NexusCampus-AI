import {
  IdDocumentKindSchema,
  VisitorCheckInInputSchema,
  VisitorDenyInputSchema,
  type IdDocumentKind,
  type VisitorPass,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useCancelVisitorPass,
  useCheckInVisitor,
  useCheckOutVisitor,
  useDenyVisitor,
} from "@nexus/services";
import { Button, Input, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  ActionModal,
  DialogFooter,
  FormStatus,
  m60ErrorKey,
  serverFieldPaths,
  useM60Permission,
} from "./PassesTab";

type FormProps = {
  readonly passId: string;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
};

function CheckInForm({ passId, onClose, onSuccess }: FormProps) {
  const t = useText();
  const online = useOnline();
  const checkIn = useCheckInVisitor();
  const [idKind, setIdKind] = useState<IdDocumentKind | "">("");
  const [last4, setLast4] = useState("");
  const [badge, setBadge] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ last4?: MessageKey; badge?: MessageKey }>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const idKindOptions = [
    { value: "", label: t("m60.pass.checkIn.idKindNone") },
    ...IdDocumentKindSchema.options.map((v) => ({
      value: v,
      label: t(`m60.pass.idKind.${camel(v)}`),
    })),
  ];

  function applyPaths(paths: ReadonlySet<string>): boolean {
    const next: { last4?: MessageKey; badge?: MessageKey } = {};
    if (paths.has("idDocumentLast4")) next.last4 = "m60.pass.checkIn.idLast4Invalid";
    if (paths.has("badgeNumber")) next.badge = "m60.pass.checkIn.badgeTooLong";
    setFieldErrors(next);
    return Object.keys(next).length > 0;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m60.action.offline");
    const parsed = VisitorCheckInInputSchema.safeParse({
      idDocumentKind: idKind === "" ? null : idKind,
      idDocumentLast4: last4.trim() || null,
      badgeNumber: badge.trim() || null,
    });
    if (!parsed.success) {
      const hasField = applyPaths(new Set(parsed.error.issues.map((i) => String(i.path[0] ?? ""))));
      setSubmitError(hasField ? null : "m60.action.invalid");
      return;
    }
    setFieldErrors({});
    setSubmitError(null);
    try {
      await checkIn.mutateAsync({ passId, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      if (!applyPaths(serverFieldPaths(err))) setSubmitError(m60ErrorKey(err));
    }
  }

  const clear = (field: "last4" | "badge") => {
    setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
    setSubmitError(null);
  };

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m60.pass.checkIn.idKind")}
        options={idKindOptions}
        value={idKind}
        className="min-h-11"
        onChange={(e) => {
          setIdKind(e.target.value as IdDocumentKind | "");
          clear("last4");
        }}
      />
      <Input
        label={t("m60.pass.checkIn.idLast4")}
        description={t("m60.pass.checkIn.idLast4Hint")}
        value={last4}
        maxLength={4}
        className="min-h-11"
        onChange={(e) => {
          setLast4(e.target.value);
          clear("last4");
        }}
        {...(fieldErrors.last4 ? { error: t(fieldErrors.last4) } : {})}
      />
      <Input
        label={t("m60.pass.checkIn.badge")}
        description={t("m60.pass.checkIn.badgeHint")}
        value={badge}
        maxLength={20}
        className="min-h-11"
        onChange={(e) => {
          setBadge(e.target.value);
          clear("badge");
        }}
        {...(fieldErrors.badge ? { error: t(fieldErrors.badge) } : {})}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={checkIn.isPending}
        online={online}
        cancelLabel={t("common.cancel")}
        submitLabel={checkIn.isPending ? t("m60.action.saving") : t("m60.pass.checkIn.submit")}
        onCancel={onClose}
      />
    </form>
  );
}

function DenyForm({ passId, onClose, onSuccess }: FormProps) {
  const t = useText();
  const online = useOnline();
  const deny = useDenyVisitor();
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m60.action.offline");
    const parsed = VisitorDenyInputSchema.safeParse({ reason: reason.trim() });
    if (!parsed.success)
      return (setFieldError("m60.pass.deny.reasonRequired"), setSubmitError(null));
    setFieldError(null);
    setSubmitError(null);
    try {
      await deny.mutateAsync({ passId, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      if (serverFieldPaths(err).has("reason")) setFieldError("m60.pass.deny.reasonRequired");
      else setSubmitError(m60ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Textarea
        label={t("m60.pass.deny.reason")}
        value={reason}
        required
        maxLength={300}
        onChange={(e) => (setReason(e.target.value), setFieldError(null), setSubmitError(null))}
        {...(fieldError ? { error: t(fieldError) } : {})}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={deny.isPending}
        online={online}
        cancelLabel={t("common.cancel")}
        submitLabel={deny.isPending ? t("m60.action.saving") : t("m60.pass.deny.submit")}
        submitVariant="danger"
        onCancel={onClose}
      />
    </form>
  );
}

/** Online-only pass lifecycle actions (`m60.visitor.manage`). */
export function PassActions({
  pass,
  onNotice,
}: {
  readonly pass: VisitorPass;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM60Permission("m60.visitor.manage");
  const checkOut = useCheckOutVisitor();
  const cancel = useCancelVisitorPass();
  const [dialog, setDialog] = useState<"checkIn" | "deny" | "cancel" | null>(null);
  const [actionError, setActionError] = useState<MessageKey | null>(null);

  if (!canManage || (pass.status !== "pre_registered" && pass.status !== "checked_in")) return null;
  const busy = checkOut.isPending || cancel.isPending;

  async function run(fn: () => Promise<unknown>, okKey: MessageKey) {
    if (!online) return setActionError("m60.action.offline");
    setActionError(null);
    try {
      await fn();
      setDialog(null);
      onNotice(okKey);
    } catch (err) {
      setActionError(m60ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {pass.status === "pre_registered" && (
          <>
            <ActionModal
              open={dialog === "checkIn"}
              onOpenChange={(o) => setDialog(o ? "checkIn" : null)}
              variant="primary"
              disabled={!online || busy}
              label={t("m60.pass.checkIn.open")}
              title={t("m60.pass.checkIn.title")}
              description={t("m60.pass.checkIn.description")}
            >
              <CheckInForm
                passId={pass.id}
                onClose={() => setDialog(null)}
                onSuccess={() => onNotice("m60.pass.checkedIn")}
              />
            </ActionModal>
            <ActionModal
              open={dialog === "deny"}
              onOpenChange={(o) => setDialog(o ? "deny" : null)}
              disabled={!online || busy}
              label={t("m60.pass.deny.open")}
              title={t("m60.pass.deny.title")}
              description={t("m60.pass.deny.description")}
            >
              <DenyForm
                passId={pass.id}
                onClose={() => setDialog(null)}
                onSuccess={() => onNotice("m60.pass.denied")}
              />
            </ActionModal>
            <ActionModal
              open={dialog === "cancel"}
              onOpenChange={(o) => {
                setDialog(o ? "cancel" : null);
                if (!o) setActionError(null);
              }}
              disabled={!online || busy}
              label={t("m60.pass.cancel.open")}
              title={t("m60.pass.cancel.title")}
              description={t("m60.pass.cancel.confirm")}
            >
              <div className="space-y-4">
                <FormStatus online={online} error={actionError} />
                <DialogFooter
                  busy={cancel.isPending}
                  online={online}
                  cancelLabel={t("m60.pass.cancel.keep")}
                  submitLabel={
                    cancel.isPending ? t("m60.action.saving") : t("m60.pass.cancel.submit")
                  }
                  submitVariant="danger"
                  onCancel={() => setDialog(null)}
                  onSubmitClick={() =>
                    void run(() => cancel.mutateAsync({ passId: pass.id }), "m60.pass.cancelled")
                  }
                />
              </div>
            </ActionModal>
          </>
        )}
        {pass.status === "checked_in" && (
          <Button
            variant="primary"
            className="min-h-11"
            disabled={!online || busy}
            onClick={() =>
              void run(() => checkOut.mutateAsync({ passId: pass.id }), "m60.pass.checkedOut")
            }
          >
            {checkOut.isPending ? t("m60.action.saving") : t("m60.pass.checkOut.open")}
          </Button>
        )}
      </div>
      <FormStatus online={online} error={dialog === "cancel" ? null : actionError} />
    </div>
  );
}
