import type { ReactNode } from "react";

export default function SectionHeader({ title, description, actions, id }: {
  title: string;
  description?: string;
  actions?: ReactNode;
  id?: string;
}) {
  return <header className="ui-section-header">
    <div className="ui-section-header__copy">
      <h2 id={id}>{title}</h2>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="ui-section-header__actions">{actions}</div>}
  </header>;
}
