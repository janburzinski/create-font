import { For, onCleanup, onMount } from "solid-js";
import { LAYOUTS, layout, setLayout } from "./layout";
import "./picker.css";

/** Switches the top-bar variant. Deliberately styled outside the design system. */
export function VariantPicker() {
  let nav!: HTMLElement;
  const step = (by: number) => {
    const i = LAYOUTS.findIndex((l) => l.value === layout());
    setLayout(LAYOUTS[(i + by + LAYOUTS.length) % LAYOUTS.length].value);
  };
  onMount(() => {
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= LAYOUTS.length) setLayout(LAYOUTS[n - 1].value);
      // arrows also nudge letters on the canvas, so they only switch while the picker has focus
      else if (nav.contains(t) && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        step(e.key === "ArrowLeft" ? -1 : 1);
        nav.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus();
      }
    };
    window.addEventListener("keydown", kd);
    onCleanup(() => window.removeEventListener("keydown", kd));
  });
  return (
    <nav ref={nav} class="variant-picker" aria-label="Top bar variants">
      <For each={LAYOUTS}>
        {(l) => (
          <button type="button" data-variant={l.value} aria-current={layout() === l.value ? "true" : undefined} onClick={() => setLayout(l.value)}>
            {l.label}
          </button>
        )}
      </For>
    </nav>
  );
}
