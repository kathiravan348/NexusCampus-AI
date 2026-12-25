import type { IdCardPrint, IdCardPrintInput, Learner } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useClassGroups, useIdCardPrint, useStaffMembers } from "@nexus/services";
import { Button, Modal, Paper, printPaper, Select } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import "./papers.css";

const WHO = ["class", "learner", "staff"] as const;
type Who = (typeof WHO)[number];
const MOST = 100;
const ALL = "all";

export interface IdCardsDialogProps {
  readonly learners: readonly Learner[];
  readonly names: ReadonlyMap<string, string>;
  readonly canLearners: boolean;
  readonly canStaff: boolean;
  readonly onClose: () => void;
}

/** ID cards of a class, one learner or staff, for a sheet to cut (NEX-814). */
export function IdCardsDialog(props: IdCardsDialogProps) {
  const { learners, names, canLearners, canStaff, onClose } = props;
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const action = useOnlineAction();
  const prepare = useIdCardPrint();
  const groups = useClassGroups().data?.items ?? [];
  const staff = (useStaffMembers(canStaff).data?.items ?? []).filter(
    (row) => row.status === "active",
  );
  const offered = WHO.filter((value) => (value === "staff" ? canStaff : canLearners));
  const [who, setWho] = useState<Who>(offered[0] ?? "class");
  const [chosen, setChosen] = useState("");
  const [copy, setCopy] = useState<IdCardPrint>();
  const owner = useRef<HTMLDivElement>(null);
  const options = {
    class: groups.map((row) => ({ value: row.id, label: row.name })),
    learner: learners
      .filter((row) => row.leftOn === null)
      .map((row) => ({
        value: row.id,
        label: `${names.get(row.id) ?? t("term.learner")} · ${row.learnerNumber}`,
      })),
    staff: [
      ...(staff.length > 1 && staff.length <= MOST
        ? [{ value: ALL, label: t("m23.cards.allStaff") }]
        : []),
      ...staff.map((row) => ({ value: row.staffProfileId, label: row.name })),
    ],
  }[who];
  const value = options.some((row) => row.value === chosen) ? chosen : (options[0]?.value ?? "");

  async function print() {
    const input: IdCardPrintInput =
      who === "class"
        ? { kind: "learner", ids: null, classGroupId: value }
        : {
            kind: who,
            ids: value === ALL ? staff.map((row) => row.staffProfileId) : [value],
            classGroupId: null,
          };
    await action.run(async () => {
      try {
        const cards = await prepare.mutateAsync(input);
        if (!owner.current) return;
        flushSync(() => setCopy(cards));
        await printPaper(owner.current);
      } finally {
        prepare.reset();
        setCopy(undefined);
      }
    }, "m23.paper.done");
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && !action.busy && onClose()}
      title={t("m23.cards.title")}
      description={t("m23.cards.hint")}
      footer={
        <>
          <Button variant="secondary" disabled={action.busy} onClick={onClose}>
            {t("common.close")}
          </Button>
          <Button
            disabled={action.disabled || value === ""}
            loading={action.busy}
            onClick={() => void print()}
          >
            {t("m23.paper.print")}
          </Button>
        </>
      }
    >
      <div ref={owner} className="space-y-4">
        <Select
          label={t("m23.cards.who")}
          value={who}
          options={offered.map((row) => ({ value: row, label: t(`m23.cards.${row}`) }))}
          onChange={(event) => setWho(WHO.find((row) => row === event.target.value) ?? "class")}
        />
        <Select
          label={t(`m23.cards.${who}`)}
          value={value}
          options={options}
          onChange={(event) => setChosen(event.target.value)}
        />
        <ActionResult action={action} />
      </div>
      {copy && (
        <Paper
          printOnly
          format="a4"
          heading={null}
          locale={runtime.locale}
          className="id-cards-paper"
        >
          <ul>
            {copy.cards.map((card) => (
              <li key={card.id}>
                <p className="flex items-center gap-2 font-semibold">
                  {runtime.logoUrl && <img alt="" src={runtime.logoUrl} className="h-6" />}
                  {card.institutionName}
                </p>
                <div className="flex gap-3">
                  <span className="id-card-photo">{t("m23.cards.photo")}</span>
                  <div>
                    <strong>{card.name}</strong>
                    {card.detail && <p>{card.detail}</p>}
                    {card.number && (
                      <p>
                        {t("m23.cards.number")}: <bdi>{card.number}</bdi>
                      </p>
                    )}
                    {card.campusName && <p>{card.campusName}</p>}
                    {card.validUntil && (
                      <p>
                        {t("m23.cards.validUntil", {
                          date: formatDate(card.validUntil, { locale }),
                        })}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Paper>
      )}
    </Modal>
  );
}
