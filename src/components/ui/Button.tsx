import { Show, splitProps } from "solid-js";
import { Icon } from "./Icon";
import type { ButtonProps, ButtonSize, ButtonVariant } from "../../types/ui";

/** The class list for a button, for elements that look like one but aren't (links). */
export function buttonClass(o: { variant?: ButtonVariant; size?: ButtonSize; iconOnly?: boolean; open?: boolean; class?: string }) {
  return [
    "btn",
    o.variant && o.variant !== "default" ? `btn-${o.variant}` : "",
    o.size && o.size !== "md" ? `btn-${o.size}` : "",
    o.iconOnly ? "btn-icon" : "",
    o.open ? "is-open" : "",
    o.class ?? "",
  ].filter(Boolean).join(" ");
}

export function Button(props: ButtonProps) {
  const [own, rest] = splitProps(props, ["variant", "size", "icon", "iconEnd", "iconOnly", "pressed", "open", "class", "children", "type"]);
  return (
    <button {...rest} type={own.type ?? "button"} class={buttonClass(own)} aria-pressed={own.pressed}>
      <Show when={own.icon}><Icon name={own.icon!} /></Show>
      <Show when={own.iconOnly} fallback={own.children}><span class="sr-only">{own.children}</span></Show>
      <Show when={own.iconEnd}><Icon name={own.iconEnd!} class="chev" /></Show>
    </button>
  );
}
