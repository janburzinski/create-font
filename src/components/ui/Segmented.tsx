import { For, type JSX } from "solid-js";

export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: JSX.Element; title?: string }[];
  onChange: (v: T) => void;
  label?: string;
}) {
  return (
    <div class="seg" role="group" aria-label={props.label}>
      <For each={props.options}>
        {(o) => (
          <button type="button" aria-pressed={props.value === o.value} title={o.title} onClick={() => props.onChange(o.value)}>
            {o.label}
          </button>
        )}
      </For>
    </div>
  );
}
