import type { ButtonHTMLAttributes, ReactNode } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  tone?: "default" | "danger";
  children: ReactNode;
};

export default function IconButton({ label, tone = "default", className = "", type = "button", children, ...props }: Props) {
  return <button
    {...props}
    type={type}
    aria-label={label}
    title={props.title ?? label}
    className={["ui-icon-button", `ui-icon-button--${tone}`, className].filter(Boolean).join(" ")}
  >{children}</button>;
}
