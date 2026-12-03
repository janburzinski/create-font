import { type JSX, createSignal, onCleanup, onMount } from "solid-js";
import { Portal } from "solid-js/web";

/**
 * A small panel that drops down from a button. It doesn't block the page:
 * clicking anywhere else or pressing Esc closes it.
 */
export function Popover(props: { anchor: HTMLElement; labelledby: string; onClose: () => void; dismissible?: boolean; children: JSX.Element; class?: string }) {
  let el!: HTMLDivElement;
  const [pos, setPos] = createSignal({ top: 0, right: 0, above: false });

  const place = () => {
    const r = props.anchor.getBoundingClientRect();
    const h = el?.offsetHeight ?? 0;
    // open upward when there's no room below
    const above = r.bottom + 8 + h > window.innerHeight - 8 && r.top - 8 - h > 8;
    setPos({ top: above ? r.top - 6 - h : r.bottom + 6, right: Math.max(8, window.innerWidth - r.right), above });
  };

  const dismiss = (refocus = false) => {
    if (props.dismissible === false) return;
    props.onClose();
    if (refocus) props.anchor.focus();
  };

  onMount(() => {
    place();
    const frame = requestAnimationFrame(place);
    el.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!el.contains(t) && !props.anchor.contains(t)) dismiss();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismiss(true);
      }
    };
    const focusOut = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null;
      if (to && !el.contains(to) && !props.anchor.contains(to)) dismiss();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    el.addEventListener("focusout", focusOut);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    onCleanup(() => {
      cancelAnimationFrame(frame);
      el.removeEventListener("focusout", focusOut);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    });
  });

  return (
    <Portal>
      <div
        ref={el}
        class={`popover ${props.class ?? ""}`}
        classList={{ above: pos().above }}
        role="dialog"
        aria-labelledby={props.labelledby}
        style={{ top: `${pos().top}px`, right: `${pos().right}px` }}
        onClick={(e) => e.stopPropagation()}
      >
        {props.children}
      </div>
    </Portal>
  );
}
