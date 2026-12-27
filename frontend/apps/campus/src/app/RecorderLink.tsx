import { useText } from "@nexus/i18n";
import { useEntitlements, useMe } from "@nexus/services";
import { Link } from "react-router";

/** From an incident to the list that says where to look on the recorder (NEX-870), for people who may see cameras. */
export function RecorderLink() {
  const t = useText();
  const me = useMe();
  const modules = useEntitlements();
  const on = modules.data?.items.some((row) => row.moduleId === "M92" && row.enabled) ?? false;
  if (!on || !me.data?.permissions.includes("m92.cameras.read")) return null;
  return (
    <Link
      to="/cameras?part=incidents"
      className="inline-flex min-h-11 items-center text-brand-primary-text underline"
    >
      {t("m92.incident.open")}
    </Link>
  );
}
