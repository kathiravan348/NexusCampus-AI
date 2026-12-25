import type { Institution, ReadinessCheckKey } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useGoLive, useReadiness } from "@nexus/services";
import { Badge, Button, Card, EmptyState, Modal, Skeleton, useToast } from "@nexus/ui-core";
import { CheckCircle2, Circle } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";
import { FormAlert } from "../m15/structureForm";

/** Each check with its text and, for a part that is not on this page, where to add it. */
const CHECKS: Record<ReadinessCheckKey, { label: MessageKey; to?: string }> = {
  campus: { label: "m01.goLive.campus" },
  academicYear: { label: "m01.goLive.academicYear" },
  classGroups: { label: "m01.goLive.classGroups", to: "/academics/structure" },
  subjects: { label: "m01.goLive.subjects", to: "/academics/structure" },
  staff: { label: "m01.goLive.staff", to: "/people/hr" },
  notifications: { label: "m01.goLive.notifications", to: "/notifications" },
};

export interface GoLiveCardProps {
  readonly institution: Institution;
  readonly online: boolean;
}

/** Setup or live: what is ready, and the switch after which families get messages (M01, L1). */
export function GoLiveCard({ institution, online }: GoLiveCardProps) {
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const readiness = useReadiness(institution.id, true);
  const goLive = useGoLive();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const { data } = readiness;

  if (!data) {
    if (readiness.isPending) return online ? <Skeleton className="h-24 w-full" /> : null;
    // The right is held for another institution of this tenant.
    if (readiness.error instanceof ApiRequestError && readiness.error.status === 404) return null;
    return (
      <EmptyState
        tone="error"
        title={t("m01.goLive.error")}
        action={
          <Button variant="secondary" onClick={() => void readiness.refetch()}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  if (data.liveAt !== null) {
    const date = formatDate(data.liveAt, {
      locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
      timeZone: institution.locale.timeZone,
    });
    return <Badge tone="success">{t("m01.goLive.liveSince", { date })}</Badge>;
  }

  const ready = data.checks.every((check) => check.done || !check.required);

  async function confirm() {
    setFailed(false);
    try {
      await goLive.mutateAsync(institution.id);
      setAsking(false);
      toast.show({ tone: "success", title: t("m01.goLive.done", { name: institution.name }) });
    } catch {
      setFailed(true);
      void readiness.refetch();
    }
  }

  return (
    <Card
      title={t("m01.goLive.title")}
      actions={
        <Button size="sm" disabled={!online || !ready} onClick={() => setAsking(true)}>
          {t("m01.goLive.action")}
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-body-sm text-text-secondary">{t("m01.goLive.intro")}</p>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {data.checks.map(({ key, done, required }) => {
            const { label, to } = CHECKS[key];
            return (
              <li key={key} className="flex min-w-0 items-start gap-2 text-body-sm">
                {done ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-success-text"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
                )}
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="break-words text-text-primary">{t(label)}</span>
                  <Badge tone={done ? "success" : required ? "warning" : "neutral"}>
                    {t(
                      done
                        ? "m01.goLive.ready"
                        : required
                          ? "m01.goLive.needed"
                          : "m01.goLive.advised",
                    )}
                  </Badge>
                  {!done && to && (
                    <Link to={to} className="font-medium text-text-primary underline">
                      {t("m01.goLive.open")}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <Modal
        open={asking}
        onOpenChange={setAsking}
        title={t("m01.goLive.confirmTitle", { name: institution.name })}
        description={t("m01.goLive.confirmBody")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {t("common.cancel")}
            </Button>
            <Button disabled={!online} loading={goLive.isPending} onClick={() => void confirm()}>
              {t("m01.goLive.action")}
            </Button>
          </>
        }
      >
        <FormAlert messageKey={failed ? "m01.goLive.failed" : null} />
      </Modal>
    </Card>
  );
}
