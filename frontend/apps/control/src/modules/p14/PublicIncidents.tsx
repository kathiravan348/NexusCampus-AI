import { Trust } from "@nexus/contracts";
import { useControlText } from "@nexus/i18n/control";
import {
  useAddIncidentUpdate,
  usePublicIncidents,
  useReportPublicIncident,
} from "@nexus/services/control";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Textarea,
} from "@nexus/ui-core";
import { useState } from "react";
import { useControlFormat } from "../../app/format";
import { FormModal } from "./FormModal";
import { IMPACT_KEY, PROGRESS_KEY, optionsOf, partName } from "./labels";

/** Public incidents, newest first; a published update is never changed (D269). */
export function PublicIncidents({
  canManage,
  parts,
}: {
  readonly canManage: boolean;
  readonly parts: readonly string[];
}) {
  const t = useControlText();
  const fmt = useControlFormat();
  const query = usePublicIncidents();
  const [open, setOpen] = useState<Trust.StatusIncident | "new" | null>(null);
  return (
    <Card headingAs="h3" title={t("p14.pub.incidents")}>
      <div className="space-y-3">
        {canManage && parts.length > 0 && (
          <Button className="min-h-11" onClick={() => setOpen("new")}>
            {t("p14.pub.newIncident")}
          </Button>
        )}
        {query.isPending ? (
          <Skeleton className="h-16" />
        ) : query.isError ? (
          <EmptyState tone="error" />
        ) : query.data.items.length === 0 ? (
          <p>{t("p14.pub.noIncidents")}</p>
        ) : (
          <ul aria-label={t("p14.pub.incidents")} className="space-y-3">
            {query.data.items.map((row) => (
              <li key={row.id} className="space-y-1 break-words text-body-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{row.title}</span>
                  <Badge tone={row.status === "resolved" ? "success" : "warning"}>
                    {t(PROGRESS_KEY[row.status])}
                  </Badge>
                  <span className="text-text-secondary">
                    {t(IMPACT_KEY[row.impact])} ·{" "}
                    {row.componentCodes.map((code) => partName(t, code)).join(", ")} ·{" "}
                    {fmt.date(row.startedAt)}
                  </span>
                </p>
                <p>{row.updates.at(-1)?.message}</p>
                {canManage && row.status !== "resolved" && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    aria-label={t("p14.pub.updateOf", { name: row.title })}
                    onClick={() => setOpen(row)}
                  >
                    {t("p14.pub.addUpdate")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {open === "new" && <NewIncident parts={parts} onClose={() => setOpen(null)} />}
      {open !== null && open !== "new" && (
        <NewUpdate incident={open} onClose={() => setOpen(null)} />
      )}
    </Card>
  );
}

function NewIncident({
  parts,
  onClose,
}: {
  readonly parts: readonly string[];
  readonly onClose: () => void;
}) {
  const t = useControlText();
  const save = useReportPublicIncident();
  const [form, setForm] = useState<Trust.StatusIncidentInput>({
    title: "",
    impact: "minor",
    componentCodes: [],
    message: "",
  });
  const input = Trust.StatusIncidentInputSchema.safeParse(form).data;
  return (
    <FormModal
      title={t("p14.pub.newIncident")}
      description={t("p14.pub.publicHint")}
      ready={input !== undefined}
      pending={save.isPending}
      onSave={async () => input !== undefined && save.mutateAsync(input)}
      onClose={onClose}
    >
      <Input
        label={t("p14.pub.what")}
        maxLength={200}
        value={form.title}
        onChange={(event) => setForm({ ...form, title: event.target.value })}
      />
      <Select
        label={t("p14.pub.impact")}
        options={optionsOf(t, IMPACT_KEY)}
        value={form.impact}
        onChange={(event) =>
          setForm({ ...form, impact: event.target.value as Trust.StatusIncident["impact"] })
        }
      />
      <fieldset className="space-y-2">
        <legend className="font-medium">{t("p14.pub.affected")}</legend>
        {parts.map((code) => (
          <Checkbox
            key={code}
            label={partName(t, code)}
            checked={form.componentCodes.includes(code)}
            onCheckedChange={(on) =>
              setForm({
                ...form,
                componentCodes: parts.filter((x) =>
                  x === code ? on === true : form.componentCodes.includes(x),
                ),
              })
            }
          />
        ))}
      </fieldset>
      <Textarea
        label={t("p14.pub.message")}
        rows={4}
        maxLength={1000}
        value={form.message}
        onChange={(event) => setForm({ ...form, message: event.target.value })}
      />
    </FormModal>
  );
}

function NewUpdate({
  incident,
  onClose,
}: {
  readonly incident: Trust.StatusIncident;
  readonly onClose: () => void;
}) {
  const t = useControlText();
  const save = useAddIncidentUpdate();
  const [form, setForm] = useState<Trust.StatusIncidentUpdateInput>({
    status: incident.status,
    message: "",
  });
  const input = Trust.StatusIncidentUpdateInputSchema.safeParse(form).data;
  return (
    <FormModal
      title={incident.title}
      description={t("p14.pub.updateHint")}
      ready={input !== undefined}
      pending={save.isPending}
      onSave={async () => input !== undefined && save.mutateAsync({ id: incident.id, input })}
      onClose={onClose}
    >
      <Select
        label={t("p14.col.status")}
        options={optionsOf(t, PROGRESS_KEY)}
        value={form.status}
        onChange={(event) =>
          setForm({ ...form, status: event.target.value as Trust.StatusIncidentState })
        }
      />
      <Textarea
        label={t("p14.pub.message")}
        rows={4}
        maxLength={1000}
        value={form.message}
        onChange={(event) => setForm({ ...form, message: event.target.value })}
      />
    </FormModal>
  );
}
