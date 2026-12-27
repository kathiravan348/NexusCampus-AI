import { HouseholdInputSchema, type Household, type FamilyWrite } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useFamilyWrite, useMe } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useId, useState, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";
import { PersonChecks } from "../../app/PeopleChecks";

export function useFamilyForm() {
  const t = useText();
  const online = useOnline();
  const { data } = useMe();
  const save = useFamilyWrite();
  const form = useId();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const restricted = data?.permissions.includes("m14.family.read_restricted");
  const manage = data?.permissions.includes("m14.family.manage");
  function close() {
    if (!save.isPending) {
      setOpen(false);
      setError(null);
    }
  }
  function dialog(
    title: string,
    build: (fields: FormData) => FamilyWrite | null,
    children: ReactNode,
  ) {
    if (!manage) return null;
    return (
      <>
        <Button variant="secondary" size="sm" disabled={!online} onClick={() => setOpen(true)}>
          {title}
        </Button>
        {open && (
          <Modal
            open
            title={title}
            size="lg"
            onOpenChange={(v) => {
              if (!v) close();
            }}
            footer={
              <FormFooter
                form={form}
                online={online}
                busy={save.isPending}
                submitLabel={t("common.save")}
                onClose={close}
              />
            }
          >
            <form
              id={form}
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!online || save.isPending) return;
                const write = build(new FormData(e.currentTarget));
                if (!write) {
                  setError("m14.write.invalid");
                  return;
                }
                save.mutate(write, {
                  onSuccess: () => {
                    setOpen(false);
                    setError(null);
                  },
                  onError: (err) => {
                    const detail = refusedPath(err);
                    setError(
                      detail?.path === "newGuardian"
                        ? "m14.write.match"
                        : detail?.conflict
                          ? "m14.write.conflict"
                          : "m14.write.failed",
                    );
                  },
                });
              }}
            >
              <FormAlert messageKey={error} />
              {children}
            </form>
          </Modal>
        )}
      </>
    );
  }
  return { dialog, restricted, open, error, manage };
}
export const value = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

/** One of the two groups of a household; its ids travel with the form. */
function Members({ kind, chosen }: { kind: "learners" | "guardians"; chosen: readonly string[] }) {
  const t = useText();
  const [ids, setIds] = useState(chosen);
  return (
    <>
      <PersonChecks
        legend={t(kind === "learners" ? "term.learner" : "term.guardian")}
        value={ids}
        onChange={setIds}
        {...(kind === "learners" ? { filter: { kind: "learner" } } : { accept: (p) => !p.isMinor })}
      />
      {ids.map((id) => (
        <input key={id} type="hidden" name={kind} value={id} />
      ))}
    </>
  );
}

export function HouseholdDialog({ row }: { row?: Household }) {
  const t = useText();
  const { dialog, open } = useFamilyForm();
  const address = ["line1", "line2", "city", "region", "postalCode", "countryCode"] as const;
  const selected = (data: FormData, key: string) => data.getAll(key).map(String);
  return dialog(
    row ? t("common.edit") : t("m14.write.add"),
    (f) => {
      const parsed = HouseholdInputSchema.safeParse({
        name: value(f, "name"),
        primaryLanguage: value(f, "language") || null,
        address: address.some((k) => value(f, k))
          ? Object.fromEntries(address.map((k) => [k, value(f, k)]))
          : null,
        learnerPersonIds: selected(f, "learners"),
        guardianPersonIds: selected(f, "guardians"),
      });
      return parsed.success
        ? { kind: "households", ...(row ? { id: row.id } : {}), body: parsed.data }
        : null;
    },
    open && (
      <>
        <Input
          required
          name="name"
          label={t("m14.write.house")}
          defaultValue={row?.name}
          maxLength={200}
        />
        <Input
          name="language"
          label={t("m14.write.language")}
          defaultValue={row?.primaryLanguage ?? ""}
        />
        <Members kind="learners" chosen={row?.learnerPersonIds ?? []} />
        <Members kind="guardians" chosen={row?.guardianPersonIds ?? []} />
        <div className="grid gap-3 sm:grid-cols-2">
          {address.map((k) => (
            <Input
              key={k}
              name={k}
              label={t(`m14.write.${k}`)}
              defaultValue={row?.address?.[k] ?? ""}
            />
          ))}
        </div>
      </>
    ),
  );
}
