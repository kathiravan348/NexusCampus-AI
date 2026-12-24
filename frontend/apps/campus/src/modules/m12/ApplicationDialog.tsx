import { ApplyInputSchema } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useAdmissionWrite,
  useEnquiries,
  useForms,
  usePrograms,
  useCalendars,
} from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";
import { ENQUIRY_SOURCE_KEYS } from "./AddEnquiryDialog";

export function ApplicationDialog({ online }: { online: boolean }) {
  const t = useText();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const save = useAdmissionWrite();
  const enquiries = (useEnquiries().data?.items ?? []).filter(
    (r) => !["lost", "applied"].includes(r.status),
  );
  const current = enquiries.find((r) => r.id === id);
  const years = useCalendars(current?.institutionId ?? null);
  const programs = usePrograms();
  const forms = useForms();
  const available = (forms.data?.items ?? []).filter(
    (r) => r.entity === "application" && r.published,
  );
  function close() {
    setOpen(false);
    setId("");
    save.reset();
  }
  const issue = refusedPath(save.error);
  return (
    <>
      <Button disabled={!online} onClick={() => setOpen(true)}>
        {t("m12.write.apply")}
      </Button>
      {open && (
        <Modal
          open
          title={t("m12.write.apply")}
          onOpenChange={(v) => {
            if (!v && !save.isPending) close();
          }}
          footer={
            <FormFooter
              online={online}
              form="m12-application"
              busy={save.isPending}
              disabled={!current}
              onClose={close}
              submitLabel={t("common.save")}
            />
          }
        >
          <form
            id="m12-application"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const input = ApplyInputSchema.safeParse(
                Object.fromEntries(new FormData(e.currentTarget)),
              );
              if (input.success && online && !save.isPending)
                save.mutate({ body: input.data }, { onSuccess: close });
            }}
          >
            <FormAlert
              messageKey={
                save.isError
                  ? issue?.path === "dateOfBirth" && issue.conflict
                    ? "m12.write.duplicate"
                    : "m12.write.failed"
                  : null
              }
            />
            <Select
              name="enquiryId"
              required
              label={t("m12.write.enquiry")}
              placeholder={t("m12.write.pick")}
              value={id}
              onChange={(e) => setId(e.target.value)}
              options={enquiries.map((r) => ({
                value: r.id,
                label: [r.learnerName, r.contactName, t(ENQUIRY_SOURCE_KEYS[r.source])].join(" · "),
              }))}
            />
            {!enquiries.length && <p>{t("m12.write.start")}</p>}
            {current && (
              <div key={current.id} className="space-y-4">
                <Input
                  name="applicationNumber"
                  required
                  maxLength={40}
                  pattern=".*\S.*"
                  label={t("m12.write.number")}
                />
                <Input name="dateOfBirth" required type="date" label={t("m12.write.birth")} />
                <Select
                  name="programId"
                  required
                  label={t("m12.add.program")}
                  options={(programs.data?.items ?? [])
                    .filter(
                      (r) =>
                        r.active &&
                        r.institutionId === current.institutionId &&
                        (!current.programId || current.programId === r.id),
                    )
                    .map((r) => ({ value: r.id, label: r.name }))}
                />
                <Select
                  name="academicYearId"
                  required
                  label={t("m12.write.year")}
                  options={(years.data?.items ?? []).map((r) => ({
                    value: r.id,
                    label: r.academicYear,
                  }))}
                />
                {!available.length ? (
                  <Input
                    name="formName"
                    label={t("m12.write.firstForm")}
                    required
                    maxLength={200}
                  />
                ) : (
                  <Select
                    name="formId"
                    required
                    label={t("m12.write.form")}
                    options={(forms.data?.items ?? [])
                      .filter((r) => r.entity === "application" && r.published)
                      .map((r) => ({ value: r.id, label: r.name }))}
                  />
                )}
              </div>
            )}
          </form>
        </Modal>
      )}
    </>
  );
}
