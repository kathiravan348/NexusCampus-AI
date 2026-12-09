import { AssetStatusInputSchema, type Asset } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSetAssetStatus } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { formField, useInventoryWrite } from "./actionError";

const STATUSES = ["in_use", "in_store", "under_repair", "disposed", "lost"] as const;

export function AssetStatusAction({ asset }: { readonly asset: Asset }) {
  const t = useText();
  const online = useOnline();
  const update = useSetAssetStatus();
  const { busy, error, setError, save } = useInventoryWrite();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Asset["status"]>(asset.status);
  const [confirming, setConfirming] = useState(false);
  const [disposedOn, setDisposedOn] = useState("");

  if (asset.status === "disposed") return null;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || !navigator.onLine || status === asset.status) return;
    const date = confirming
      ? disposedOn
      : formField(new FormData(event.currentTarget), "disposedOn");
    if (status === "disposed" && (!date || date < asset.purchasedOn)) {
      setError("m57.assetAction.dateInvalid");
      return;
    }
    const parsed = AssetStatusInputSchema.safeParse({
      status,
      disposedOn: status === "disposed" ? date : null,
    });
    if (!parsed.success) {
      setError("m57.action.invalid");
      return;
    }
    if (status === "disposed" && !confirming) {
      setDisposedOn(date);
      setError(null);
      setConfirming(true);
      return;
    }
    void save(async () => {
      await update.mutateAsync({ assetId: asset.id, input: parsed.data });
      setOpen(false);
    });
  }

  return (
    <div className="space-y-2">
      <Modal
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          if (next) {
            setStatus(asset.status);
            setDisposedOn("");
            setConfirming(false);
            setError(null);
          }
          setOpen(next);
        }}
        trigger={
          <Button variant="secondary" className="min-h-11 min-w-11" disabled={!online || busy}>
            {t("m57.assetAction.change")}
          </Button>
        }
        title={t(confirming ? "m57.assetAction.confirm" : "m57.assetAction.change")}
        description={confirming ? t("m57.assetAction.confirmBody") : undefined}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {!confirming && (
            <fieldset disabled={busy} className="min-w-0 space-y-3">
              <Select
                label={t("m57.assetAction.status")}
                value={status}
                onChange={(event) => {
                  const value = event.target.value;
                  setStatus(STATUSES.find((option) => option === value) ?? asset.status);
                  setError(null);
                }}
                options={STATUSES.map((value) => ({
                  value,
                  label: t(`m57.assetStatus.${camel(value)}`),
                }))}
                className="min-h-11"
              />
              {status === "disposed" && (
                <Input
                  name="disposedOn"
                  label={t("m57.assets.disposedOn")}
                  type="date"
                  min={asset.purchasedOn}
                  defaultValue={disposedOn}
                  required
                  className="min-h-11"
                />
              )}
            </fieldset>
          )}
          {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 min-w-11"
              disabled={busy}
              onClick={() => (confirming ? setConfirming(false) : setOpen(false))}
            >
              {t(confirming ? "common.back" : "common.cancel")}
            </Button>
            <Button
              type="submit"
              className="min-h-11 min-w-11"
              disabled={!online || busy || status === asset.status}
            >
              {t(confirming ? "m57.action.confirm" : "common.save")}
            </Button>
          </div>
        </form>
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m57.action.offline")}</p>}
    </div>
  );
}
