import type { ReactNode } from "react";

export default function EmptyState({ title, description, icon, action }: {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return <div className="ui-empty-state">
    {icon && <div className="ui-empty-state__icon" aria-hidden="true">{icon}</div>}
    <h3>{title}</h3>
    {description && <p>{description}</p>}
    {action && <div className="ui-empty-state__action">{action}</div>}
  </div>;
}
