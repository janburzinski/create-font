import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";
import { Icon } from "./Icon";

export interface MenuItem {
  label: string;
  icon?: string;
  hint?: string;
  disabled?: boolean;
  /** makes the item one of a set of choices, ticked when chosen */
  checked?: boolean;
  /** with checked: an on/off setting of its own rather than one of a set */
  checkbox?: boolean;
  /** plays no interface sound of its own */
  silent?: boolean;
  onSelect: () => void;
}

/** A line between groups, or a quiet title over the group below it. */
export type MenuEntry = MenuItem | { separator: true } | { heading: string };

/** A small menu that drops down from a button, right-aligned to it, kept inside the window. */
export function Menu(props: {
  anchor: HTMLElement;
  label: string;
  items: MenuEntry[];
  onClose: () => void;
  /** the anchor's own click opens and closes the menu, so a press on it isn't a press "away" */
  anchorToggles?: boolean;
}) {
  let el!: HTMLDivElement;
  const r = props.anchor.getBoundingClientRect();
  const [pos, setPos] = createSignal({ right: Math.max(8, window.innerWidth - r.right), above: false });
  const below = window.innerHeight - r.bottom - 14;
  const over = r.top - 14;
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

  // shifted left when it would run off the left edge; opened upward when only there is room
  const place = () => setPos({
    right: Math.min(Math.max(8, window.innerWidth - r.right), Math.max(8, window.innerWidth - 8 - el.offsetWidth)),
    above: el.scrollHeight > below && over > below,
  });

  onMount(() => {
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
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
      ro.disconnect();
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
    });
  });

  return (
    // inside a modal dialog, only the dialog takes clicks: open there
    <Portal mount={props.anchor.closest("dialog") ?? document.body}>
      <div
        ref={el}
        class="menu"
        classList={{ above: pos().above }}
        role="menu"
        aria-label={props.label}
        style={pos().above
          ? { bottom: `${window.innerHeight - r.top + 6}px`, right: `${pos().right}px`, "max-height": `${over}px` }
          : { top: `${r.bottom + 6}px`, right: `${pos().right}px`, "max-height": `calc(100dvh - ${r.bottom + 14}px)` }}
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
          {(entry) => {
            if ("separator" in entry) return <div class="menu-sep" role="separator" />;
            if ("heading" in entry) return <div class="menu-heading" role="presentation">{entry.heading}</div>;
            const it = entry;
            return (
            <button
              type="button"
              role={it.checked === undefined ? "menuitem" : it.checkbox ? "menuitemcheckbox" : "menuitemradio"}
              data-silent={it.silent ? "" : undefined}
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
            );
          }}
        </For>
      </div>
    </Portal>
  );
}
