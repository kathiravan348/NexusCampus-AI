import type { ClassGroup, ReportCardCheck, ReportCardsInput } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import {
  useCalendars,
  useCheckReportCards,
  useGradingSchemes,
  useMakeReportCards,
  useNamesOfLearners,
} from "@nexus/services";
import { Button, Modal, Select, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { FormAlert, refusedPath } from "../m15/structureForm";
import { CheckedCards, isReady } from "./CheckedCards";

const REFUSED: Readonly<Record<string, MessageKey>> = {
  openAssessments: "m22.make.stillOpen",
  learnerIds: "m22.make.changed",
};

export interface MakeCardsDialogProps {
  readonly groups: readonly ClassGroup[];
  readonly online: boolean;
  /** Called with the class of the new cards. */
  readonly onMade: (groupId: string) => void;
  readonly onClose: () => void;
}

/** Shows what making the report cards of a class changes, then makes the chosen ones (NEX-813). */
export function MakeCardsDialog({ groups, online, onMade, onClose }: MakeCardsDialogProps) {
  const t = useText();
  const toast = useToast();
  const { locale } = useRuntime();
  const local = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const look = useCheckReportCards();
  const make = useMakeReportCards();
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const group = groups.find((row) => row.id === groupId);
  const calendars = useCalendars(group?.institutionId ?? null);
  const year = calendars.data?.items.find((row) => row.id === group?.academicYearId);
  const schemes = (useGradingSchemes().data?.items ?? []).filter(
    (row) => row.institutionId === group?.institutionId,
  );
  const [term, setTerm] = useState<string | null>(null);
  const [scheme, setScheme] = useState("");
  const [seen, setSeen] = useState<{ check: ReportCardCheck; input: ReportCardsInput }>();
  const { names } = useNamesOfLearners((seen?.check.rows ?? []).map((row) => row.learnerId));
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const termId = term ?? year?.periods[0]?.id ?? "";
  const schemeId = schemes.some((row) => row.id === scheme) ? scheme : (schemes[0]?.id ?? "");
  const busy = look.isPending || make.isPending;
  const chosen = (seen?.check.rows ?? [])
    .filter((row) => isReady(row) && !left.has(row.learnerId))
    .map((row) => row.learnerId);
  const again = (change: () => void) => {
    change();
    setSeen(undefined);
    setAlert(null);
  };

  async function check() {
    setAlert(null);
    const input = { classGroupId: groupId, periodId: termId || null, gradingSchemeId: schemeId };
    try {
      setSeen({ check: await look.mutateAsync(input), input });
      setLeft(new Set());
    } catch {
      setAlert("m22.make.checkFailed");
    }
  }
  async function save() {
    if (!seen) return;
    setAlert(null);
    try {
      const { made } = await make.mutateAsync({ ...seen.input, learnerIds: chosen });
      toast.show({ tone: "success", title: t("m22.make.made", { count: made }) });
      onMade(groupId);
    } catch (error) {
      setAlert(REFUSED[refusedPath(error)?.path ?? ""] ?? "m15.write.saveFailed");
    }
  }

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => !open && !busy && onClose()}
      title={t("m22.make.title")}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          {seen && seen.check.openAssessments === 0 && chosen.length > 0 ? (
            <Button disabled={!online || busy} loading={busy} onClick={() => void save()}>
              {t("m22.make.make", { count: chosen.length })}
            </Button>
          ) : (
            <Button
              disabled={!online || busy || !group || !schemeId}
              loading={look.isPending}
              onClick={() => void check()}
            >
              {t("m22.make.check")}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <FormAlert messageKey={alert} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Select
            label={t("m22.filter.group")}
            value={groupId}
            options={groups.map((row) => ({ value: row.id, label: row.name }))}
            onChange={(event) =>
              again(() => {
                setGroupId(event.target.value);
                setTerm(null);
              })
            }
          />
          <Select
            label={t("m22.list.term")}
            value={termId}
            options={[
              ...(year?.periods ?? []).map((row) => ({ value: row.id, label: row.name })),
              { value: "", label: t("m22.make.wholeYear") },
            ]}
            onChange={(event) => again(() => setTerm(event.target.value))}
          />
          <Select
            label={t("m22.make.scheme")}
            value={schemeId}
            options={schemes.map((row) => ({ value: row.id, label: row.name }))}
            onChange={(event) => again(() => setScheme(event.target.value))}
          />
        </div>
        <p className="text-body-sm text-text-secondary">{t("m22.make.hint")}</p>
        {group && calendars.data && schemes.length === 0 && (
          <p role="status">{t("m22.make.noScheme")}</p>
        )}
        {seen && seen.check.openAssessments > 0 && (
          <p role="alert" className="text-danger-text">
            {t("m22.make.open", { count: seen.check.openAssessments })}
          </p>
        )}
        {seen && (
          <CheckedCards
            check={seen.check}
            names={names}
            left={left}
            percent={(value) => formatNumber(value, local, { maximumFractionDigits: 2 })}
            onLeft={setLeft}
          />
        )}
      </div>
    </Modal>
  );
}
