export interface FolioMarkProps {
  size?: number
  class?: string
}

export function FolioMark(props: FolioMarkProps) {
  const size = () => props.size ?? 16
  return (
    <svg width={size()} height={size()} viewBox="0 0 16 16" fill="none" aria-hidden="true" class={props.class}>
      <path
        d="M5.5 2.2H12.6C13.26 2.2 13.8 2.74 13.8 3.4V10.5"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        opacity="0.48"
      />
      <path
        fill-rule="evenodd"
        clip-rule="evenodd"
        d="M3.4 4.4H10.6C11.26 4.4 11.8 4.94 11.8 5.6V12.6C11.8 13.26 11.26 13.8 10.6 13.8H3.4C2.74 13.8 2.2 13.26 2.2 12.6V5.6C2.2 4.94 2.74 4.4 3.4 4.4ZM3.8 6V11.2H10.2V6H3.8Z"
        fill="currentColor"
      />
      <circle cx="8.5" cy="7.7" r="1.2" fill="var(--colors-accent-default)" />
    </svg>
  )
}
