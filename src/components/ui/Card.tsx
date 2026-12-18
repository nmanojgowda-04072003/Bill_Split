import type { HTMLAttributes, ReactNode } from "react";

type Props = HTMLAttributes<HTMLElement> & {
  as?: "section" | "article" | "div";
  padding?: "none" | "sm" | "md" | "lg";
  children: ReactNode;
};

export default function Card({ as: Element = "div", padding = "md", className = "", children, ...props }: Props) {
  return <Element {...props} className={["ui-card", `ui-card--${padding}`, className].filter(Boolean).join(" ")}>{children}</Element>;
}
