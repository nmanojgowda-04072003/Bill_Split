import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";
type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
};

export default function Button({
  variant = "secondary", size = "md", loading = false, leadingIcon, trailingIcon,
  className = "", children, disabled, type = "button", ...props
}: Props) {
  return <button
    {...props}
    type={type}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    className={["ui-button", `ui-button--${variant}`, `ui-button--${size}`, className].filter(Boolean).join(" ")}
  >
    {loading ? <Loader2 className="ui-button__spinner" size={16} aria-hidden="true" /> : leadingIcon}
    <span className="ui-button__label">{children}</span>
    {!loading && trailingIcon}
  </button>;
}
