import {
  RiskSignalSettingInputSchema,
  type RiskSignal,
  type RiskSignalSetting,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useDecideRiskSignal,
  useRiskSignalSetting,
  useSetRiskSignalSetting,
  useWellbeingFileLink,
} from "@nexus/services";
import { Badge, Button, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { m62ErrorKey, m62FieldPaths, useM62Permission, useM62StaffName } from "./actionError";
import { PiaFileField } from "./PiaFileField";
import { M62FormFooter } from "./PointForm";

/**
 * Confirmation controls for a pending AI risk signal (`m62.safeguarding.manage`).
 * A trained person always confirms the decision; online only (A-3…A-5, D199).
 */
export function RiskDecisionControls({
  signal,
  onNotice,
}: {
  readonly signal: RiskSignal;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const allowed = useM62Permission("m62.safeguarding.manage");
  const online = useOnline();
  const decide = useDecideRiskSignal();
  const [choice, setChoice] = useState<"acted_on" | "dismissed" | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  if (!allowed || signal.decision !== "pending") return null;

  async function onConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!choice) return;
    setSubmitError(null);
    try {
      await decide.mutateAsync({ signalId: signal.id, input: { decision: choice } });
      setChoice(null);
      onNotice("m62.risk.decided");
    } catch (err) {
      setSubmitError(m62ErrorKey(err));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      <Button
        variant="primary"
        className="min-h-11"
        disabled={!online}
        onClick={() => {
          setSubmitError(null);
          setChoice("acted_on");
        }}
      >
        {t("m62.risk.actOnAction")}
      </Button>
      <Button
        variant="secondary"
        className="min-h-11"
        disabled={!online}
        onClick={() => {
          setSubmitError(null);
          setChoice("dismissed");
        }}
      >
        {t("m62.risk.dismissAction")}
      </Button>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m62.action.offline")}</span>
      )}
      <Modal
        open={choice !== null}
        onOpenChange={(open) => {
          if (!open) setChoice(null);
        }}
        title={
          choice === "acted_on" ? t("m62.risk.confirmActTitle") : t("m62.risk.confirmDismissTitle")
        }
        description={t("m62.risk.confirmDecisionBody")}
      >
        {choice !== null && (
          <form noValidate onSubmit={(e) => void onConfirm(e)} className="space-y-3">
            <M62FormFooter
              pending={decide.isPending}
              submitKey={choice === "acted_on" ? "m62.risk.actOnAction" : "m62.risk.dismissAction"}
              error={submitError}
              onClose={() => setChoice(null)}
            />
          </form>
        )}
      </Modal>
    </div>
  );
}

function SettingSwitchModal({
  setting,
  onNotice,
}: {
  readonly setting: RiskSignalSetting;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const setSetting = useSetRiskSignalSetting();
  const [open, setOpen] = useState(false);
  const [piaFileId, setPiaFileId] = useState<string | null>(null);
  const [piaError, setPiaError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const enabling = !setting.enabled;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextPia = enabling ? piaFileId : setting.piaFileId;
    const parsed = RiskSignalSettingInputSchema.safeParse({
      enabled: enabling,
      piaFileId: nextPia,
    });
    if (!parsed.success) {
      if (enabling) {
        setPiaError("m62.risk.piaFileRequired");
        return setSubmitError(null);
      }
      return setSubmitError("m62.action.invalid");
    }

    setPiaError(null);
    setSubmitError(null);
    try {
      await setSetting.mutateAsync(parsed.data);
      setOpen(false);
      onNotice("m62.risk.settingUpdated");
    } catch (err) {
      if (m62FieldPaths(err).has("piaFileId")) {
        setPiaError("m62.risk.piaFileRejected");
      } else {
        setSubmitError(m62ErrorKey(err));
      }
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setPiaFileId(null);
            setPiaError(null);
            setSubmitError(null);
          }
        }}
        trigger={
          <Button
            variant={enabling ? "primary" : "secondary"}
            className="min-h-11"
            disabled={!online}
          >
            {t(enabling ? "m62.risk.switchOnAction" : "m62.risk.switchOffAction")}
          </Button>
        }
        title={t(enabling ? "m62.risk.switchOnTitle" : "m62.risk.switchOffTitle")}
        description={t(enabling ? "m62.risk.switchOnDescription" : "m62.risk.switchOffDescription")}
      >
        {open && (
          <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
            {enabling && (
              <PiaFileField
                fileId={piaFileId}
                required
                error={piaError ?? undefined}
                onChange={(next) => {
                  setPiaFileId(next);
                  setPiaError(null);
                }}
              />
            )}
            <M62FormFooter
              pending={setSetting.isPending}
              submitKey={enabling ? "m62.risk.switchOnAction" : "m62.risk.switchOffAction"}
              error={submitError}
              onClose={() => setOpen(false)}
            />
          </form>
        )}
      </Modal>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m62.action.offline")}</span>
      )}
    </div>
  );
}

/**
 * Tenant AI risk-signal switch panel (`m62.safeguarding.manage`, D203 / D225).
 * Shows current state, changer and PIA link; switching on requires uploading a PIA file.
 */
export function RiskSignalSwitchPanel({
  onNotice,
}: {
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const canManage = useM62Permission("m62.safeguarding.manage");
  const online = useOnline();
  const staffName = useM62StaffName();
  const settingQuery = useRiskSignalSetting();
  const fileLink = useWellbeingFileLink();
  const setting = settingQuery.data;
  if (!setting) return null;

  async function onOpenPia(fileId: string) {
    if (!online || fileLink.isPending) return;
    try {
      const { url } = await fileLink.mutateAsync(fileId);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      onNotice(!online ? "m62.action.offline" : "m62.file.cannotOpen");
    } finally {
      fileLink.reset();
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border-default bg-bg-raised p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <h3 className="text-body font-semibold text-text-primary">
            {t("m62.risk.settingHeading")}
          </h3>
          <Badge tone={setting.enabled ? "success" : "neutral"}>
            {t(setting.enabled ? "m62.risk.settingOn" : "m62.risk.settingOff")}
          </Badge>
        </div>
        <SettingSwitchModal setting={setting} onNotice={onNotice} />
      </div>
      {canManage && setting.piaFileId && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body-sm text-text-secondary">{t("m62.risk.piaOnFile")}</span>
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            loading={fileLink.isPending}
            disabled={!online || fileLink.isPending}
            onClick={() => void onOpenPia(setting.piaFileId!)}
          >
            {t("m62.risk.piaOpen")}
          </Button>
        </div>
      )}
      {setting.changedByStaffProfileId && setting.changedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m62.risk.settingChanged", {
            changer: staffName(setting.changedByStaffProfileId),
            time: formatDateTime(setting.changedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
    </div>
  );
}
