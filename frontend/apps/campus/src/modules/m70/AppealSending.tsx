import { AppealSendInputSchema, type AppealDraft } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useDonorSegments, useSendAppeal } from "@nexus/services";
import { useRuntime } from "../../app/TenantRuntime";
import { useStaffName } from "../m41/SessionSchedule";
import { useM70Permission } from "./actionError";
import { WriteDialog, WriteForm } from "./DialogFooter";

const MANAGE = "m70.donation.manage";
const line = "text-body-sm text-text-secondary";

/** Sending an approved appeal, and afterwards how it went out: counts only, never names (D281, V-7). */
export function AppealSending({ draft, live }: { draft: AppealDraft; live: boolean }) {
  const t = useText();
  const allowed = useM70Permission(MANAGE);
  if (draft.sending !== null) return <Sent sending={draft.sending} />;
  if (!allowed || (draft.decision !== "accepted" && draft.decision !== "edited")) return null;
  if (!live) return <p className={line}>{t("m70.appeal.needsLive")}</p>;
  return (
    <WriteDialog permission={MANAGE} label="m70.appeal.send">
      {(close) => <SendForm draftId={draft.id} close={close} />}
    </WriteDialog>
  );
}

function SendForm({ draftId, close }: { draftId: string; close: (saved?: boolean) => void }) {
  const t = useText();
  const send = useSendAppeal();
  const segments = useDonorSegments({ decision: "accepted" });
  return (
    <WriteForm
      close={close}
      note="m70.appeal.note"
      submitKey="m70.appeal.send"
      conflict="m70.appeal.refused"
      fields={[
        {
          name: "segmentId",
          label: "m70.appeal.to",
          options: [
            { value: "", label: t("m70.appeal.everyone") },
            ...(segments.data?.items ?? []).map((row) => ({ value: row.id, label: row.name })),
          ],
        },
      ]}
      parse={(values) =>
        AppealSendInputSchema.safeParse({ segmentId: values["segmentId"] || null })
      }
      save={(input) => send.mutateAsync({ draftId, input })}
    />
  );
}

function Sent({ sending }: { sending: NonNullable<AppealDraft["sending"]> }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const staffName = useStaffName();
  const segments = useDonorSegments({ decision: "accepted" });
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const { sentAt, sentByStaffProfileId, segmentId, recipients, delivered, notReachable } = sending;
  const group =
    segmentId === null
      ? t("m70.appeal.everyone")
      : (segments.data?.items.find((row) => row.id === segmentId)?.name ?? t("m70.common.none"));
  return (
    <div className={`space-y-1 border-t border-border-default pt-2 ${line}`}>
      <p>
        {t("m70.appeal.sentBy", {
          name: staffName(sentByStaffProfileId),
          time: formatDateTime(sentAt, { locale: safeLocale, timeZone }),
        })}
      </p>
      <p>{t("m70.appeal.sentTo", { group })}</p>
      <p className="font-medium text-text-primary">
        {t("m70.appeal.reached", { delivered, recipients })}
      </p>
      {notReachable > 0 && <p>{t("m70.appeal.notReachable", { count: notReachable })}</p>}
    </div>
  );
}
