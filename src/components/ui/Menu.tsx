import { For, Show, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";
import { Icon } from "./Icon";

export interface MenuItem {
  label: string;
  icon?: string;
  hint?: string;
  disabled?: boolean;
  /** makes the item one of a set of choices, ticked when chosen */
  checked?: boolean;
  onSelect: () => void;
}

/** A small menu that drops down from a button, right-aligned to it. */
export function Menu(props: {
  anchor: HTMLElement;
  label: string;
  items: MenuItem[];
  onClose: () => void;
  /** the anchor's own click opens and closes the menu, so a press on it isn't a press "away" */
  anchorToggles?: boolean;
}) {
  let el!: HTMLDivElement;
  const r = props.anchor.getBoundingClientRect();
  const items = () => [...el.querySelectorAll<HTMLButtonElement>("[role^=menuitem]:not([disabled])")];
  const move = (by: number) => {
    const list = items();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(i + by + list.length) % list.length].focus();
  };

  const closeAndFocus = () => {
    props.onClose();
    props.anchor.focus();
  };

  onMount(() => {
    items()[0]?.focus();
    const away = (e: PointerEvent) => {
      const target = e.target as Node;
      if (el.contains(target) || (props.anchorToggles && props.anchor.contains(target))) return;
      props.onClose();
    };
    const gone = () => props.onClose();
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("resize", gone);
    window.addEventListener("blur", gone);
    onCleanup(() => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
    });
  });

  return (
    <Portal>
      <div
        ref={el}
        class="menu"
        role="menu"
        aria-label={props.label}
        style={{ top: `${r.bottom + 6}px`, right: `${Math.max(8, window.innerWidth - r.right)}px` }}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), move(1));
          else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
          else if (e.key === "Home") (e.preventDefault(), items()[0]?.focus());
          else if (e.key === "End") (e.preventDefault(), items().at(-1)?.focus());
          else if (e.key === "Escape") (e.preventDefault(), closeAndFocus());
          else if (e.key === "Tab") closeAndFocus();
        }}
      >
        <For each={props.items}>
          {(it) => (
            <button
              type="button"
              role={it.checked === undefined ? "menuitem" : "menuitemradio"}
              aria-checked={it.checked === undefined ? undefined : it.checked}
              class="menu-item"
              disabled={it.disabled}
              onClick={() => {
                props.onClose();
                it.onSelect();
              }}
            >
              <Show when={it.icon}>
                <Icon name={it.icon!} />
              </Show>
              <span>{it.label}</span>
              <Show when={it.hint}>
                <span class="menu-hint">{it.hint}</span>
              </Show>
              <Show when={it.checked}>
                <span class="menu-check"><Icon name="check" /></span>
              </Show>
            </button>
          )}
        </For>
      </div>
    </Portal>
  );
}
