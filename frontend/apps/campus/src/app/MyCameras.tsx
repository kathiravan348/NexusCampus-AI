import { useText } from "@nexus/i18n";
import { useCameraAccess, useEntitlements, useMe, useSession } from "@nexus/services";
import { Card } from "@nexus/ui-core";
import { Cctv } from "lucide-react";
import { Link } from "react-router";

/** The way to the live pictures, only for staff who were chosen (NEX-869). It is in no menu. */
export function MyCameras() {
  const t = useText();
  const me = useMe();
  const modules = useEntitlements();
  const tenantId = useSession().session?.tenantId;
  const on = modules.data?.items.some((row) => row.moduleId === "M92" && row.enabled) ?? false;
  const staff =
    me.data?.roleProfiles.some(
      (row) => row.tenantId === tenantId && row.kind === "staff" && row.status === "active",
    ) ?? false;
  const access = useCameraAccess(on && staff);
  if (!on || !staff || !access.data?.choices.length) return null;
  return (
    <Link
      to="/watch-cameras"
      className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
    >
      <Card className="transition-colors hover:bg-bg-raised">
        <div className="flex items-start gap-3">
          <Cctv className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary-text" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <span className="block text-body font-medium text-text-primary">
              {t("m92.watch.title")}
            </span>
            <span className="block text-body-sm text-text-secondary">{t("m92.watch.summary")}</span>
          </div>
        </div>
      </Card>
    </Link>
  );
}
