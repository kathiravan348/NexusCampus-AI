import { PromotionActionSchema, type RolloverClasses as Classes } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Badge, Select } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";

const ACTIONS = PromotionActionSchema.options;
const cell = "p-2 text-start align-top";

interface Props {
  readonly data: Classes;
  readonly classGroupId: string;
  readonly onSelect: (classGroupId: string) => void;
}

/** A year-end run by class: what happens to each class, and how full the next year's classes get (NEX-815). */
export function RolloverClasses({ data, classGroupId, onSelect }: Props) {
  const t = useText();
  const { locale } = useRuntime();
  const number = (value: number) =>
    formatNumber(value, isPseudoLocale(locale) ? SOURCE_LOCALE : locale);
  return (
    <section aria-labelledby="rollover-classes" className="space-y-3">
      <h2 id="rollover-classes" className="font-semibold text-text-primary">
        {t("m86.classes.heading")}
      </h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <div
          role="region"
          aria-label={t("m86.classes.current")}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard access for scrollable table
          tabIndex={0}
          className="overflow-x-auto rounded-lg border border-border-default bg-bg-surface"
        >
          <table className="w-full text-body-sm">
            <caption className="p-2 text-start text-text-secondary">
              {t("m86.classes.current")}
            </caption>
            <thead>
              <tr>
                <th scope="col" className={cell}>
                  {t("term.class")}
                </th>
                {ACTIONS.map((action) => (
                  <th key={action} scope="col" className={cell}>
                    {t(`m86.action.${action}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.classes.map((row) => (
                <tr key={row.classGroupId} className="border-t border-border-default">
                  <th scope="row" className={`${cell} font-medium`}>
                    {row.name}
                  </th>
                  {ACTIONS.map((action) => (
                    <td key={action} className={cell}>
                      {number(row.counts[action])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div
          role="region"
          aria-label={t("m86.classes.next")}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard access for scrollable table
          tabIndex={0}
          className="overflow-x-auto rounded-lg border border-border-default bg-bg-surface"
        >
          <table className="w-full text-body-sm">
            <caption className="p-2 text-start text-text-secondary">
              {t("m86.classes.next")}
            </caption>
            <thead>
              <tr>
                {(["incoming", "enrolled", "places"] as const).map((key, index) => [
                  index === 0 && (
                    <th key="class" scope="col" className={cell}>
                      {t("m86.change.target")}
                    </th>
                  ),
                  <th key={key} scope="col" className={cell}>
                    {t(`m86.classes.${key}`)}
                  </th>,
                ])}
              </tr>
            </thead>
            <tbody>
              {data.targets.map((row) => {
                const left =
                  row.capacity === null ? null : row.capacity - row.incoming - row.enrolled;
                return (
                  <tr key={row.classGroupId} className="border-t border-border-default">
                    <th scope="row" className={`${cell} font-medium`}>
                      {row.name}
                    </th>
                    <td className={cell}>{number(row.incoming)}</td>
                    <td className={cell}>{number(row.enrolled)}</td>
                    <td className={cell}>
                      {left === null ? (
                        t("m86.classes.noLimit")
                      ) : left < 0 ? (
                        <Badge tone="warning">{t("m86.classes.over", { count: -left })}</Badge>
                      ) : (
                        number(left)
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {data.targets.length === 0 && (
            <p className="p-2 text-body-sm text-text-primary">{t("m86.classes.noNext")}</p>
          )}
        </div>
      </div>
      <Select
        label={t("m86.classes.show")}
        className="min-h-11"
        value={classGroupId}
        options={[
          { value: "", label: t("m86.classes.all") },
          ...data.classes.map((row) => ({ value: row.classGroupId, label: row.name })),
        ]}
        onChange={(event) => onSelect(event.target.value)}
      />
    </section>
  );
}
