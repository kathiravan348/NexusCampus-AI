import { DashboardEmbedInputSchema, type Dashboard } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSetDashboardEmbed } from "@nexus/services";
import { Textarea } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** The websites that may show the viewer's own dashboard, one address per line (D268). */
export function EmbedSettings({ row }: { readonly row: Dashboard }) {
  const t = useText();
  const action = useOnlineAction();
  const save = useSetDashboardEmbed();
  const start = row.embed.allowedOrigins.join("\n");
  const [text, setText] = useState(start);
  const allowedOrigins = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const input = DashboardEmbedInputSchema.safeParse({ allowedOrigins }).data;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m74.embed.open")}
        confirmLabel={t("m74.edit.save")}
        title={t("m74.embed.title")}
        description={t("m74.embed.body")}
        ready={input !== undefined}
        onOpen={() => setText(start)}
        onConfirm={async () =>
          input !== undefined &&
          action.run(
            () => save.mutateAsync({ id: row.id, input }),
            input.allowedOrigins.length > 0 ? "m74.edit.saved" : "m74.embed.off",
          )
        }
      >
        <Textarea
          label={t("m74.embed.addresses")}
          description={t("m74.embed.hint")}
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          {...(input === undefined ? { error: t("m74.embed.wrong") } : {})}
        />
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}
