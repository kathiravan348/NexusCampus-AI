import {
  PositionSourceSchema,
  SourceSettingsSchema,
  TrackerRegistrationSchema,
  type PositionSource,
  type SourceStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { usePositionSettings } from "@nexus/services";
import { Badge, Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { TimeQueryState } from "../m49/StaffPicker";
import { m52ErrorKey } from "./actionError";

const SIGNED = ["tracker", "gps"] as const;

/** Transport managers choose where a bus position comes from and register a tracker or GPS feed (NEX-846). */
export function PositionSources({
  vehicleId,
  plate,
}: {
  readonly vehicleId: string;
  readonly plate: string;
}) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title={t("m52.source.title", { plate })}
      description={t("m52.source.help")}
      trigger={
        <Button className="min-h-11" variant="secondary" disabled={!online}>
          {t("m52.source.open")}
        </Button>
      }
    >
      {open && <Loaded vehicleId={vehicleId} />}
    </Modal>
  );
}

function Loaded({ vehicleId }: { readonly vehicleId: string }) {
  const { query } = usePositionSettings(vehicleId);
  if (!query.data || query.isError) return <TimeQueryState query={query} />;
  return (
    <div className="space-y-6">
      <Settings status={query.data} />
      {SIGNED.map((source) => (
        <Certificate key={source} source={source} status={query.data} />
      ))}
    </div>
  );
}

function Settings({ status }: { readonly status: SourceStatus }) {
  const t = useText();
  const online = useOnline();
  const { save } = usePositionSettings(status.vehicleId);
  const [main, setMain] = useState<string>(status.main);
  const [backup, setBackup] = useState<string>(status.backup ?? "");
  const [silence, setSilence] = useState(String(status.silence));
  const [days, setDays] = useState(status.days === null ? "" : String(status.days));
  const change = SourceSettingsSchema.safeParse({
    vehicleId: status.vehicleId,
    main,
    backup: backup || null,
    silence: Number(silence),
    days: days.trim() ? Number(days) : null,
  });
  const options = PositionSourceSchema.options.map((value) => ({
    value: value as string,
    label: t(`m52.source.name.${value}`),
  }));
  const unregistered = [...new Set([main, backup])].filter(
    (value): value is "tracker" | "gps" =>
      SIGNED.some((s) => s === value) && !status.registered.some((s) => s === value),
  );
  return (
    <div className="space-y-4">
      <SourceNow active={status.active} />
      <Select
        label={t("m52.source.main")}
        options={options}
        value={main}
        onChange={(e) => setMain(e.target.value)}
      />
      <Select
        label={t("m52.source.backup")}
        options={[{ value: "", label: t("m52.source.none") }, ...options]}
        value={backup}
        onChange={(e) => setBackup(e.target.value)}
      />
      {unregistered.map((value) => (
        <p key={value} className="text-body-sm text-text-secondary">
          {t("m52.source.notReady", { source: t(`m52.source.name.${value}`) })}
        </p>
      ))}
      <Input
        type="number"
        min={30}
        max={3600}
        label={t("m52.source.silence")}
        value={silence}
        onChange={(e) => setSilence(e.target.value)}
      />
      <Input
        type="number"
        min={1}
        max={36500}
        label={t("m52.source.days")}
        description={t("m52.source.daysHelp")}
        value={days}
        onChange={(e) => setDays(e.target.value)}
      />
      {!change.success && (
        <p role="alert">{t(main === backup ? "m52.source.same" : "m52.action.invalid")}</p>
      )}
      <Outcome error={save.error} saved={save.isSuccess ? "m52.source.saved" : undefined} />
      <Button
        disabled={!change.success || !online || save.isPending}
        onClick={() => {
          if (change.success) save.mutate(change.data);
        }}
      >
        {t("common.save")}
      </Button>
    </div>
  );
}

function SourceNow({ active }: { readonly active: PositionSource | null }) {
  const t = useText();
  return (
    <p className="flex flex-wrap items-center gap-2">
      {t("m52.source.now")}
      <Badge tone={active ? "success" : "neutral"}>
        {t(active ? `m52.source.name.${active}` : "m52.source.silent")}
      </Badge>
    </p>
  );
}

function Certificate({
  source,
  status,
}: {
  readonly source: (typeof SIGNED)[number];
  readonly status: SourceStatus;
}) {
  const t = useText();
  const online = useOnline();
  const { certificate } = usePositionSettings(status.vehicleId);
  const [text, setText] = useState("");
  const registered = status.registered.includes(source);
  const name = t(`m52.source.name.${source}`);
  const input = TrackerRegistrationSchema.safeParse({
    vehicleId: status.vehicleId,
    source,
    certificate: text.replaceAll("\r\n", "\n").trim(),
  });
  return (
    <section className="space-y-2 border-t border-border-default pt-4">
      <h3 className="font-semibold">{name}</h3>
      <p className="text-body-sm text-text-secondary">
        {t(registered ? "m52.source.registered" : `m52.source.setup.${source}`)}
      </p>
      {!registered && (
        <Textarea
          label={t("m52.source.certificate", { source: name })}
          description={t("m52.source.certificateHelp")}
          error={text && !input.success ? t("m52.source.certificateInvalid") : undefined}
          rows={4}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <Outcome error={certificate.error} />
      <Button
        variant="secondary"
        disabled={!online || certificate.isPending || (!registered && !input.success)}
        onClick={() => {
          if (registered)
            certificate.mutate({ vehicleId: status.vehicleId, source, certificate: null });
          else if (input.success) certificate.mutate(input.data, { onSuccess: () => setText("") });
        }}
      >
        {t(registered ? "m52.source.end" : "m52.source.register", { source: name })}
      </Button>
    </section>
  );
}

function Outcome({ error, saved }: { readonly error: unknown; readonly saved?: MessageKey }) {
  const t = useText();
  if (error) return <p role="alert">{t(m52ErrorKey(error))}</p>;
  return saved ? <p role="status">{t(saved)}</p> : null;
}
