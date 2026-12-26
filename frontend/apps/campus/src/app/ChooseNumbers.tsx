import { MY_NUMBERS_MAX, type HomeFigureCode, type MyNumbers } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSaveMyNumbers } from "@nexus/services";
import { Checkbox, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { MODULES } from "./modules";
import { ActionResult, ConfirmButton, useOnlineAction } from "./OnlineAction";

/** The figures of one module under its name in the menu, in the order of the answer. */
function byModule(choices: MyNumbers["choices"]) {
  const groups = new Map<string, HomeFigureCode[]>();
  for (const { code, moduleId } of choices) {
    const group = groups.get(moduleId);
    if (group) group.push(code);
    else groups.set(moduleId, [code]);
  }
  return [...groups];
}

/** Lets a person put up to eight figures on their own home and switch the weekly summary on (D344). */
export function ChooseNumbers({ own }: { readonly own: MyNumbers }) {
  const t = useText();
  const save = useSaveMyNumbers();
  const action = useOnlineAction();
  const [codes, setCodes] = useState(own.codes);
  const [weekly, setWeekly] = useState(own.weekly);
  const full = codes.length >= MY_NUMBERS_MAX;

  function tick(code: HomeFigureCode, on: boolean) {
    const next = on ? [...codes, code] : codes.filter((row) => row !== code);
    setCodes(next);
    if (next.length === 0) setWeekly(false);
  }

  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m28.numbers.choose")}
        confirmLabel={t("common.save")}
        title={t("m28.numbers.choose")}
        description={t("m28.numbers.chooseHelp", { max: MY_NUMBERS_MAX })}
        keepOnFailure
        onOpen={() => {
          setCodes(own.codes);
          setWeekly(own.weekly);
        }}
        onConfirm={() => action.run(() => save.mutateAsync({ codes, weekly }), "m28.numbers.saved")}
      >
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m28.numbers.count", { count: codes.length, max: MY_NUMBERS_MAX })}
        </p>
        <div className="max-h-[32vh] sm:max-h-[50vh] space-y-4 overflow-y-auto p-1">
          {byModule(own.choices).map(([moduleId, list]) => {
            const entry = MODULES.find((row) => row.moduleId === moduleId);
            return (
              <fieldset key={moduleId} className="space-y-2">
                <legend className="text-body font-medium text-text-primary">
                  {t(entry?.navKey ?? "m28.numbers.other")}
                </legend>
                {list.map((code) => (
                  <Checkbox
                    key={code}
                    label={t(`m28.figures.name.${code}`)}
                    checked={codes.includes(code)}
                    disabled={full && !codes.includes(code)}
                    onCheckedChange={(on) => tick(code, on === true)}
                  />
                ))}
              </fieldset>
            );
          })}
        </div>
        <Switch
          label={t("m28.numbers.weekly")}
          description={t("m28.numbers.weeklyHelp")}
          checked={weekly}
          disabled={codes.length === 0}
          onCheckedChange={setWeekly}
        />
        {action.result?.ok === false && <ActionResult action={action} />}
      </ConfirmButton>
      {action.result?.ok && <ActionResult action={action} />}
    </div>
  );
}
