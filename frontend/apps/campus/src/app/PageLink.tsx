import type { ReactNode } from "react";
import { Link } from "react-router";
import { MODULES } from "./modules";
import { useModuleAccess } from "./RouteGuard";

export interface PageLinkProps {
  readonly to: string;
  readonly className: string;
  readonly children: ReactNode;
}

/** Links to a module page only when the viewer may open it; the text stays readable without the link (NEX-857). */
export function PageLink({ to, className, children }: PageLinkProps) {
  const access = useModuleAccess();
  const page = MODULES.find((entry) => `/${entry.path}` === to);
  if (page && !access.isVisible(page)) return <>{children}</>;
  return (
    <Link to={to} className={className}>
      {children}
    </Link>
  );
}
