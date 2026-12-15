import * as KobalteTextField from "@kobalte/core/text-field";
import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import { cx } from "styled-system/css";
import { textField } from "styled-system/recipes";

export interface TextFieldProps {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  readOnly?: boolean;
  name?: string;
  id?: string;
  class?: string;
  children: JSX.Element;
}

export function TextField(props: TextFieldProps) {
  const rest = omit(props, "class", "children");
  const styles = textField();
  return (
    <KobalteTextField.Root class={cx(styles.root, props.class)} {...rest}>
      {props.children}
    </KobalteTextField.Root>
  );
}

export interface TextFieldLabelProps {
  class?: string;
  children: JSX.Element;
}

export function TextFieldLabel(props: TextFieldLabelProps) {
  const styles = textField();
  return (
    <KobalteTextField.Label class={cx(styles.label, props.class)}>
      {props.children}
    </KobalteTextField.Label>
  );
}

export interface TextFieldInputProps extends Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  "class" | keyof KobalteTextField.TextFieldInputCommonProps<HTMLInputElement>
> {
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  onInput?: JSX.EventHandlerUnion<HTMLInputElement, InputEvent>;
  class?: string;
}

export function TextFieldInput(props: TextFieldInputProps) {
  const rest = omit(props, "type", "class");
  const styles = textField();
  return (
    <KobalteTextField.Input
      type={props.type ?? "text"}
      class={cx(styles.input, props.class)}
      {...rest}
    />
  );
}
