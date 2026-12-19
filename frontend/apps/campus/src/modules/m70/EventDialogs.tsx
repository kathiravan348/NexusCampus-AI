import {
  AlumniEventInputSchema,
  AlumniEventModeSchema,
  AlumniEventStatusInputSchema,
  type AlumniEvent,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAddAlumniEvent, useUpdateAlumniEvent, useSetAlumniEventStatus } from "@nexus/services";
import { camel } from "../m38/SupportPlanList";
import { utc, useM70Permission } from "./actionError";
import { WriteDialog, WriteForm } from "./DialogFooter";

export function EventDialog({ event }: { event?: AlumniEvent }) {
  const t = useText();
  const add = useAddAlumniEvent();
  const update = useUpdateAlumniEvent();
  const status = useSetAlumniEventStatus();
  const allowed = useM70Permission("m70.alumni.manage");
  if (!allowed || (event && event.status !== "draft" && event.status !== "published")) return null;

  return (
    <div className="flex flex-wrap gap-2">
      <WriteDialog
        permission="m70.alumni.manage"
        label={event ? "m70.action.edit" : "m70.action.addEvent"}
      >
        {(close) => (
          <WriteForm
            close={close}
            fields={[
              { name: "title", label: "m70.field.title", initial: event?.title },
              {
                name: "mode",
                label: "m70.filter.mode",
                initial: event?.mode ?? "in_person",
                options: AlumniEventModeSchema.options.map((value) => ({
                  value,
                  label: t(`m70.event.mode.${camel(value)}`),
                })),
              },
              {
                name: "startsAt",
                label: "m70.field.startsUtc",
                type: "datetime-local",
                initial: event?.startsAt.slice(0, -1),
              },
              {
                name: "endsAt",
                label: "m70.field.endsUtc",
                type: "datetime-local",
                initial: event?.endsAt.slice(0, -1),
              },
              { name: "venue", label: "m70.field.venue", initial: event?.venue ?? "" },
              {
                name: "capacity",
                label: "m70.field.capacity",
                type: "number",
                initial: String(event?.capacity ?? ""),
              },
            ]}
            parse={(values) =>
              AlumniEventInputSchema.safeParse({
                title: values["title"],
                mode: values["mode"],
                startsAt: utc(values["startsAt"] ?? ""),
                endsAt: utc(values["endsAt"] ?? ""),
                venue: values["venue"]?.trim() || null,
                capacity: values["capacity"] ? Number(values["capacity"]) : null,
              })
            }
            save={(input) =>
              event ? update.mutateAsync({ eventId: event.id, input }) : add.mutateAsync(input)
            }
          />
        )}
      </WriteDialog>
      {event &&
        [event.status === "draft" ? "published" : "completed", "cancelled"].map((value) => (
          <WriteDialog
            key={value}
            permission="m70.alumni.manage"
            label={
              value === "published"
                ? "m70.action.publish"
                : value === "completed"
                  ? "m70.action.complete"
                  : "m70.action.cancelEvent"
            }
          >
            {(close) => (
              <WriteForm
                close={close}
                submitKey="m70.action.confirm"
                note={
                  value === "cancelled"
                    ? "m70.action.confirmCancelEvent"
                    : "m70.action.confirmStatus"
                }
                parse={() => AlumniEventStatusInputSchema.safeParse({ status: value })}
                save={(input) => status.mutateAsync({ eventId: event.id, input })}
              />
            )}
          </WriteDialog>
        ))}
    </div>
  );
}
