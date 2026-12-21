import * as KobalteTextField from '@kobalte/core/text-field'
import type { JSX } from '@solidjs/web'
import { omit } from 'solid-js'
import { cx } from 'styled-system/css'
import { textField } from 'styled-system/recipes'

export type TextFieldSize = 'md' | 'sm'

export interface TextFieldProps {
  value?: string
  defaultValue?: string
  onChange?: (value: string) => void
  disabled?: boolean
  required?: boolean
  readOnly?: boolean
  name?: string
  id?: string
  size?: TextFieldSize
  class?: string
  children: JSX.Element
}

export function TextField(props: TextFieldProps) {
  const rest = omit(props, 'size', 'class', 'children')
  const styles = () => textField({ size: props.size ?? 'md' })
  return (
    <KobalteTextField.Root class={cx(styles().root, props.class)} {...rest}>
      {props.children}
    </KobalteTextField.Root>
  )
}

export interface TextFieldLabelProps {
  class?: string
  children: JSX.Element
}

export function TextFieldLabel(props: TextFieldLabelProps) {
  const styles = textField()
  return <KobalteTextField.Label class={cx(styles.label, props.class)}>{props.children}</KobalteTextField.Label>
}

export interface TextFieldInputProps extends Omit<
  JSX.InputHTMLAttributes<HTMLInputElement>,
  'class' | 'size' | keyof KobalteTextField.TextFieldInputCommonProps<HTMLInputElement>
> {
  id?: string
  size?: TextFieldSize
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
  onInput?: JSX.EventHandlerUnion<HTMLInputElement, InputEvent>
  class?: string
}

export function TextFieldInput(props: TextFieldInputProps) {
  const rest = omit(props, 'type', 'size', 'class')
  const styles = () => textField({ size: props.size ?? 'md' })
  return <KobalteTextField.Input type={props.type ?? 'text'} class={cx(styles().input, props.class)} {...rest} />
}

export interface TextFieldTextAreaProps extends Omit<
  JSX.TextareaHTMLAttributes<HTMLTextAreaElement>,
  'class' | keyof KobalteTextField.TextFieldTextAreaCommonProps<HTMLTextAreaElement>
> {
  id?: string
  size?: TextFieldSize
  autoResize?: boolean
  submitOnEnter?: boolean
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
  onInput?: JSX.EventHandlerUnion<HTMLTextAreaElement, InputEvent>
  class?: string
}

export function TextFieldTextArea(props: TextFieldTextAreaProps) {
  const rest = omit(props, 'size', 'class')
  const styles = () => textField({ size: props.size ?? 'md' })
  return <KobalteTextField.TextArea class={cx(styles().textarea, props.class)} {...rest} />
}
