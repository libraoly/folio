import * as KobalteRadioGroup from "@kobalte/core/radio-group";
import type { JSX } from "@solidjs/web";
import { omit } from "solid-js";
import { cx } from "styled-system/css";
import { radioGroup } from "styled-system/recipes";

export interface RadioGroupProps {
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

export function RadioGroup(props: RadioGroupProps) {
  const rest = omit(props, "class", "children");
  const styles = radioGroup();
  return (
    <KobalteRadioGroup.Root class={cx(styles.root, props.class)} {...rest}>
      {props.children}
    </KobalteRadioGroup.Root>
  );
}

export interface RadioGroupLabelProps {
  class?: string;
  children: JSX.Element;
}

export function RadioGroupLabel(props: RadioGroupLabelProps) {
  const styles = radioGroup();
  return (
    <KobalteRadioGroup.Label class={cx(styles.label, props.class)}>
      {props.children}
    </KobalteRadioGroup.Label>
  );
}

export interface RadioGroupItemProps {
  value: string;
  disabled?: boolean;
  class?: string;
  children: JSX.Element;
}

export function RadioGroupItem(props: RadioGroupItemProps) {
  const styles = radioGroup();
  return (
    <KobalteRadioGroup.Item
      value={props.value}
      disabled={props.disabled}
      class={cx(styles.item, props.class)}
    >
      <KobalteRadioGroup.ItemInput />
      <KobalteRadioGroup.ItemControl class={styles.itemControl}>
        <KobalteRadioGroup.ItemIndicator class={styles.itemIndicator} />
      </KobalteRadioGroup.ItemControl>
      <KobalteRadioGroup.ItemLabel class={styles.itemLabel}>
        {props.children}
      </KobalteRadioGroup.ItemLabel>
    </KobalteRadioGroup.Item>
  );
}
