import type { ClassGroup } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useBellSchedules } from "@nexus/services";
import { Select } from "@nexus/ui-core";

export function BellChoice({
  group,
  choose,
}: {
  group: ClassGroup | undefined;
  choose: (start: string, end: string) => void;
}) {
  const t = useText();
  const schedules = useBellSchedules();
  const options = (schedules.data?.items ?? [])
    .filter((s) => s.institutionId === group?.institutionId)
    .flatMap((s) =>
      s.periods
        .filter((p) => !p.isBreak)
        .map((p) => ({
          value: s.id + "/" + p.code,
          label:
            s.name +
            " · " +
            p.label +
            " · " +
            t("m16.week.timeRange", { start: p.start, end: p.end }),
          period: p,
        })),
    );
  if (!options.length) return null;
  return (
    <Select
      label={t("m16.publish.bell")}
      value=""
      options={[{ value: "", label: t("m16.publish.manual") }, ...options]}
      onChange={(e) => {
        const p = options.find((o) => o.value === e.target.value)?.period;
        if (p) choose(p.start, p.end);
      }}
    />
  );
}
