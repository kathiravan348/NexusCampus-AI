import {
  ReportInputSchema,
  type Dataset,
  type ReportAggregate,
  type ReportInput,
} from "@nexus/contracts";

/** What a field does in a report: it is shown, or a total is made of it. A field that is not used is absent. */
export type FieldUse = "show" | ReportAggregate["fn"];

export interface ReportForm {
  readonly name: string;
  readonly datasetCode: string;
  /** In the order in which the columns appear. */
  readonly uses: Readonly<Record<string, FieldUse>>;
  readonly from: string;
  readonly to: string;
  /** `field:asc`, `field:desc` or empty. */
  readonly sort: string;
}

/** The report behind a form. With a total, the shown fields are what the totals are split by. */
export function toInput(form: ReportForm, dataset: Dataset): ReportInput | null {
  const used = Object.entries(form.uses)
    .filter(([key]) => dataset.fields.some((field) => field.key === key))
    .map(([key, use]) => ({ key, use }));
  const aggregates = used.flatMap(({ key, use }) =>
    use === "show" ? [] : [{ field: key, fn: use }],
  );
  const dateField = dataset.fields.find((field) => field.type === "date")?.key;
  const [field, direction] = form.sort.split(":");
  if (form.from !== "" && form.to !== "" && form.to < form.from) return null;
  const parsed = ReportInputSchema.safeParse({
    name: form.name,
    datasetCode: form.datasetCode,
    columns: used.map(({ key }) => key),
    groupBy:
      aggregates.length > 0 ? used.filter(({ use }) => use === "show").map(({ key }) => key) : [],
    aggregates,
    filters:
      dateField === undefined
        ? []
        : [
            ...(form.from === "" ? [] : [{ field: dateField, op: "gte", value: form.from }]),
            ...(form.to === "" ? [] : [{ field: dateField, op: "lte", value: form.to }]),
          ],
    sort: used.some(({ key }) => key === field) ? [{ field, direction }] : [],
  });
  return parsed.success ? parsed.data : null;
}

/** The form for a report, or null when the form cannot hold all of it: then editing would lose a part. */
export function toForm(report: ReportInput, dataset: Dataset): ReportForm | null {
  const totals = new Map(report.aggregates.map(({ field, fn }) => [field, fn]));
  const date = (op: "gte" | "lte") => {
    const value = report.filters.find((filter) => filter.op === op)?.value;
    return typeof value === "string" ? value : "";
  };
  const [sort] = report.sort;
  const form: ReportForm = {
    name: report.name,
    datasetCode: report.datasetCode,
    uses: Object.fromEntries(report.columns.map((key) => [key, totals.get(key) ?? "show"])),
    from: date("gte"),
    to: date("lte"),
    sort: sort ? `${sort.field}:${sort.direction}` : "",
  };
  const again = toInput(form, dataset);
  const shape = ({ columns, groupBy, aggregates, filters, sort: order }: ReportInput) =>
    JSON.stringify([
      columns,
      groupBy,
      aggregates.map(({ field, fn }) => [field, fn]),
      filters.map(({ field, op, value }) => [field, op, value]),
      order.map(({ field, direction }) => [field, direction]),
    ]);
  return again !== null && shape(again) === shape(report) ? form : null;
}
