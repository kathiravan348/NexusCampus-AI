import {
  DashboardInputSchema,
  type Dashboard,
  type DashboardInput,
  type ReportDefinition,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useChangeDashboard,
  useCreateDashboard,
  useDeleteDashboard,
  useMe,
  useReportDefinitions,
  useShareDashboard,
} from "@nexus/services";
import { Button, Checkbox, Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { EmbedSettings } from "./EmbedSettings";
import { ShareButton } from "./ShareReport";

type Tile = DashboardInput["tiles"][number];

export const CHART_KEY = {
  table: "m74.chart.table",
  bar: "m74.chart.bar",
  line: "m74.chart.line",
  kpi: "m74.chart.kpi",
  pie: "m74.chart.pie",
} as const satisfies Readonly<Record<Tile["chart"], MessageKey>>;
const CHARTS = Object.keys(CHART_KEY) as readonly Tile["chart"][];
const MOST_TILES = 24;

const useMayManage = () => useMe().data?.permissions.includes("m74.dashboards.manage") ?? false;

/** Makes a new private dashboard from reports the viewer may open (D267). */
export function NewDashboard() {
  const t = useText();
  const action = useOnlineAction();
  const create = useCreateDashboard();
  const reports = useReportDefinitions().data?.items ?? [];
  const [form, setForm] = useState<DashboardInput>({ name: "", tiles: [] });
  const input = DashboardInputSchema.safeParse(form).data;
  if (!useMayManage() || reports.length === 0) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m74.board.new")}
        confirmLabel={t("m74.edit.save")}
        title={t("m74.board.new")}
        description={t("m74.board.newBody")}
        ready={input !== undefined}
        onOpen={() => setForm({ name: "", tiles: [] })}
        onConfirm={async () =>
          input !== undefined && action.run(() => create.mutateAsync(input), "m74.edit.saved")
        }
      >
        <Fields form={form} onChange={setForm} reports={reports} />
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** Changes, shares or deletes the viewer's own dashboard. */
export function OwnDashboardActions({ row }: { readonly row: Dashboard }) {
  const t = useText();
  const me = useMe();
  const action = useOnlineAction();
  const change = useChangeDashboard();
  const remove = useDeleteDashboard();
  const share = useShareDashboard();
  const reports = useReportDefinitions().data?.items ?? [];
  const start: DashboardInput = {
    name: row.name,
    tiles: [...row.tiles]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map(({ reportId, chart, w }) => ({ reportId, chart, wide: w > 6 })),
  };
  const [form, setForm] = useState(start);
  const input = DashboardInputSchema.safeParse(form).data;
  const own = me.data?.roleProfiles.some((profile) => profile.id === row.ownerStaffProfileId);
  if (!useMayManage() || !own) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          action={action}
          label={t("m74.edit.change")}
          confirmLabel={t("m74.edit.save")}
          title={t("m74.board.edit")}
          description={t("m74.board.editBody")}
          ready={input !== undefined}
          onOpen={() => setForm(start)}
          onConfirm={async () =>
            input !== undefined &&
            action.run(() => change.mutateAsync({ id: row.id, input }), "m74.edit.saved")
          }
        >
          <Fields form={form} onChange={setForm} reports={reports} />
        </ConfirmButton>
        <ConfirmButton
          action={action}
          label={t("m74.edit.delete")}
          title={t("m74.board.deleteTitle")}
          description={t("m74.board.deleteBody")}
          danger
          onConfirm={() => action.run(() => remove.mutateAsync(row.id), "m74.edit.deleted")}
        />
      </div>
      <ActionResult action={action} />
      <ShareButton
        sharedRoleIds={row.sharedRoleIds}
        title={t("m74.board.share")}
        description={t("m74.board.shareBody")}
        privateKey="m74.board.private"
        onShare={(sharedRoleIds) => share.mutateAsync({ id: row.id, input: { sharedRoleIds } })}
      />
      <EmbedSettings row={row} />
    </div>
  );
}

function Fields({
  form,
  onChange,
  reports,
}: {
  readonly form: DashboardInput;
  readonly onChange: (form: DashboardInput) => void;
  readonly reports: readonly ReportDefinition[];
}) {
  const t = useText();
  const setTile = (at: number, change: Partial<Tile>) =>
    onChange({
      ...form,
      tiles: form.tiles.map((tile, index) => (index === at ? { ...tile, ...change } : tile)),
    });
  const [first] = reports;
  return (
    <div className="max-h-96 space-y-3 overflow-y-auto p-1">
      <Input
        label={t("m74.board.name")}
        className="min-h-11"
        maxLength={200}
        value={form.name}
        onChange={(event) => onChange({ ...form, name: event.target.value })}
      />
      {form.tiles.map((tile, at) => (
        <fieldset key={at} className="space-y-2 rounded-md border border-border-default p-3">
          <legend className="px-1 font-semibold">
            {t("m74.board.tile", { number: String(at + 1) })}
          </legend>
          <Select
            label={t("m74.schedule.report")}
            options={reports.map(({ id, name }) => ({ value: id, label: name }))}
            value={tile.reportId}
            onChange={(event) => setTile(at, { reportId: event.target.value })}
          />
          <Select
            label={t("m74.board.chart")}
            options={CHARTS.map((value) => ({ value, label: t(CHART_KEY[value]) }))}
            value={tile.chart}
            onChange={(event) => setTile(at, { chart: event.target.value as Tile["chart"] })}
          />
          <Checkbox
            label={t("m74.board.wide")}
            checked={tile.wide}
            onCheckedChange={(on) => setTile(at, { wide: on === true })}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={() =>
              onChange({ ...form, tiles: form.tiles.filter((_, index) => index !== at) })
            }
          >
            {t("m74.board.removeTile")}
          </Button>
        </fieldset>
      ))}
      {first && form.tiles.length < MOST_TILES && (
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          onClick={() =>
            onChange({
              ...form,
              tiles: [...form.tiles, { reportId: first.id, chart: "bar", wide: false }],
            })
          }
        >
          {t("m74.board.addTile")}
        </Button>
      )}
    </div>
  );
}
