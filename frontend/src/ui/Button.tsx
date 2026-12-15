import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import { cx } from "styled-system/css";
import { button } from "styled-system/recipes";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "md" | "sm" | "icon" | "iconSm" | "iconXs";

export interface ButtonProps extends Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, "class"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  unstyled?: boolean;
  class?: string;
}

export function Button(props: ButtonProps) {
  const rest = omit(props, "variant", "size", "unstyled", "type", "class", "children");
  return (
    <button
      type={props.type ?? "button"}
      class={
        props.unstyled
          ? props.class
          : cx(button({ variant: props.variant, size: props.size }), props.class)
      }
      {...rest}
    >
      {props.children}
    </button>
  );
}
