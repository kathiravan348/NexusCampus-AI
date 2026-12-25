import { useText } from "@nexus/i18n";
import { Button, EmptyState } from "@nexus/ui-core";
import { RefreshCw } from "lucide-react";
import { usePwaUpdate } from "../pwa/registerPwa";

/** A screen that did not load, most often because the app was updated while this tab was open (NEX-820). */
export function RouteError() {
  const t = useText();
  const { needRefresh, update } = usePwaUpdate();
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <EmptyState
        tone="error"
        title={t("common.shell.screenFailedTitle")}
        description={t("common.shell.screenFailedBody")}
        action={
          <Button onClick={() => (needRefresh ? update() : window.location.reload())}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {t("common.pwa.reload")}
          </Button>
        }
      />
    </main>
  );
}
