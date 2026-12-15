export interface FolioMarkProps {
  size?: number;
  class?: string;
}

export function FolioMark(props: FolioMarkProps) {
  const size = () => props.size ?? 16;
  return (
    <svg
      width={size()}
      height={size()}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      class={props.class}
    >
      <path
        d="M2.5 5.2V2.5H5.2M10.8 2.5H13.5V5.2M13.5 10.8V13.5H10.8M5.2 13.5H2.5V10.8"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="square"
      />
      <circle cx="10.5" cy="5.5" r="1.5" fill="var(--colors-accent-default)" />
    </svg>
  );
}
