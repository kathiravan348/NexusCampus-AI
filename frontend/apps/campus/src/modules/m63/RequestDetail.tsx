import type { ServiceCatalogueItem, ServiceRequest } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useCommentServiceRequest,
  useServiceRequestEvents,
  useSetServiceRequestStatus,
} from "@nexus/services";
import { Badge, Button, EmptyState, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { ManageActions } from "./ManageActions";
import { m63ErrorKey } from "./actionError";

export function RequestDetail({
  request,
  catalogue,
  manager,
  canWrite,
  own,
}: {
  readonly request: ServiceRequest;
  readonly catalogue: readonly ServiceCatalogueItem[];
  readonly manager: boolean;
  readonly canWrite: boolean;
  readonly own: boolean;
}) {
  const t = useText();
  const online = useOnline();
  const events = useServiceRequestEvents(request.id);
  const comment = useCommentServiceRequest();
  const status = useSetServiceRequestStatus();
  const [text, setText] = useState("");
  const [visibility, setVisibility] = useState<"requester" | "internal">("requester");
  const [withdrawing, setWithdrawing] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const catalogueItem = catalogue.find((item) => item.id === request.catalogueItemId);
  const mayComment =
    canWrite && (manager || own) && request.status !== "closed" && request.status !== "withdrawn";
  const mayWithdraw =
    canWrite && own && (request.status === "open" || request.status === "waiting");
  const rows = events.data?.items.filter(
    (row) => row.serviceRequestId === request.id && (manager || row.visibility === "requester"),
  );

  async function save(action: "comment" | "withdraw") {
    if (inFlight.current) return;
    if (!online || navigator.onLine === false) {
      setError("m63.action.offline");
      return;
    }
    if (action === "comment" ? !mayComment || !text.trim() : !mayWithdraw) return;

    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      if (action === "comment") {
        await comment.mutateAsync({
          serviceRequestId: request.id,
          input: { text: text.trim(), visibility: manager ? visibility : "requester" },
        });
        setText("");
        setVisibility("requester");
      } else {
        await status.mutateAsync({
          serviceRequestId: request.id,
          input: { toStatus: "withdrawn", note: null },
        });
        setWithdrawing(false);
      }
    } catch (failure) {
      setError(m63ErrorKey(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const errorNotice = error && (
    <p role="alert" className="text-body-sm text-danger-text">
      {t(error)}
    </p>
  );

  return (
    <div className="space-y-4 border-t border-border-default pt-3">
      {catalogueItem && (
        <p className="break-words text-text-secondary">
          {t("m63.detail.catalogue", { name: catalogueItem.name })}
        </p>
      )}
      <p className="whitespace-pre-wrap break-words text-text-primary">{request.body}</p>
      <h3 className="font-semibold text-text-primary">{t("m63.detail.activity")}</h3>
      {!rows ? (
        <TimeQueryState query={events} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m63.detail.noActivity")} />
      ) : (
        <ul className="space-y-3" aria-label={t("m63.detail.activity")}>
          {rows.map((row) => (
            <li key={row.id} className="space-y-1 rounded-lg border border-border-default p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-text-primary">
                  {t(`m63.event.${camel(row.kind)}`)}
                </span>
                {row.visibility === "internal" && <Badge>{t("m63.comment.internal")}</Badge>}
              </div>
              <p className="text-body-sm text-text-secondary">
                {t("m63.detail.eventTime", { time: new Date(row.createdAt) })}
              </p>
              {row.fromStatus && row.toStatus && (
                <p className="text-text-secondary">
                  {t("m63.detail.statusChange", {
                    from: t(`m63.status.${camel(row.fromStatus)}`),
                    to: t(`m63.status.${camel(row.toStatus)}`),
                  })}
                </p>
              )}
              {row.text && <p className="whitespace-pre-wrap break-words">{row.text}</p>}
            </li>
          ))}
        </ul>
      )}
      {mayComment && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save("comment");
          }}
        >
          <Textarea
            label={t("m63.comment.label")}
            value={text}
            maxLength={4000}
            disabled={!online || busy}
            onChange={(event) => setText(event.target.value)}
          />
          {manager && (
            <Select
              className="min-h-11"
              label={t("m63.comment.visibility")}
              value={visibility}
              disabled={!online || busy}
              options={(["requester", "internal"] as const).map((value) => ({
                value,
                label: t(`m63.comment.${value}`),
              }))}
              onChange={(event) =>
                setVisibility(event.target.value === "internal" ? "internal" : "requester")
              }
            />
          )}
          <Button type="submit" className="min-h-11" disabled={!online || busy || !text.trim()}>
            {t("m63.comment.submit")}
          </Button>
        </form>
      )}
      {mayWithdraw && (
        <Modal
          open={withdrawing}
          onOpenChange={(open) => {
            if (!busy) {
              setWithdrawing(open);
              setError(null);
            }
          }}
          title={t("m63.detail.withdraw")}
          description={t("m63.detail.withdrawConfirm")}
          trigger={
            <Button variant="secondary" className="min-h-11" disabled={!online || busy}>
              {t("m63.detail.withdraw")}
            </Button>
          }
        >
          <div className="space-y-3">
            {!online && <p>{t("m63.action.offline")}</p>}
            {errorNotice}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                className="min-h-11"
                disabled={busy}
                onClick={() => setWithdrawing(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                className="min-h-11"
                disabled={!online || busy}
                onClick={() => void save("withdraw")}
              >
                {t("m63.action.confirm")}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {!online && (mayComment || mayWithdraw || manager) && (
        <p className="text-body-sm text-text-secondary">{t("m63.action.offline")}</p>
      )}
      {!withdrawing && errorNotice}
      {manager && online && <ManageActions request={request} catalogue={catalogue} />}
    </div>
  );
}
