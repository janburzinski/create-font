import { For, Show, createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { createStore } from "solid-js/store";
import { Segmented } from "../ui/Segmented";
import { CodeBar, Section } from "./Example";
import type { ForcedState, PlaygroundControl, PlaygroundProps, PlaygroundValues } from "../../types/catalog";

const STATES: ForcedState[] = ["hover", "focus", "active"];
const STATE_LABEL: Record<ForcedState, string> = { hover: "Hover", focus: "Focus", active: "Pressed" };

/**
 * One component, live, with its props and states as toggles underneath, and the code for what's shown.
 * Forced states put .ds-hover / .ds-focus / .ds-active on the target elements (see lib/catalog/force-states).
 */
export function Playground(props: PlaygroundProps) {
  const [values, setValues] = createStore<PlaygroundValues>({ ...props.initial });
  const [forced, setForced] = createSignal<ForcedState[]>([]);
  let stage!: HTMLDivElement;

  const apply = () => {
    const on = forced();
    for (const el of stage.querySelectorAll(props.target ?? ".btn")) for (const s of STATES) el.classList.toggle(`ds-${s}`, on.includes(s));
  };
  // re-applied whenever the preview re-renders or rewrites a class list
  onMount(() => {
    const watch = new MutationObserver(apply);
    watch.observe(stage, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    onCleanup(() => watch.disconnect());
  });
  createEffect(apply);

  const rows = () => props.controls.filter((c): c is Exclude<PlaygroundControl, { kind: "toggle" }> => c.kind !== "toggle");
  const toggles = () => props.controls.filter((c) => c.kind === "toggle");
  const flip = (s: ForcedState) => setForced(forced().includes(s) ? forced().filter((x) => x !== s) : [...forced(), s]);

  return (
    <Section title="Playground" note="Change the props and hold a state on to see exactly how the component draws it.">
      <div class="ds-card ds-play">
        <div ref={stage} class="ds-stage center">{props.render(values)}</div>
        <div class="ds-controls">
          <For each={rows()}>
            {(c) => (
              <>
                <span class="label">{c.label}</span>
                {c.kind === "choice"
                  ? <Segmented label={c.label} value={String(values[c.key])} options={c.options} onChange={(v) => setValues(c.key, v)} />
                  : <input class="input" aria-label={c.label} value={String(values[c.key])} onInput={(e) => setValues(c.key, e.currentTarget.value)} />}
              </>
            )}
          </For>
          <Show when={toggles().length}>
            <span class="label">Options</span>
            <div class="ds-toggles">
              <For each={toggles()}>
                {(c) => <button type="button" class="btn btn-sm" aria-pressed={!!values[c.key]} onClick={() => setValues(c.key, !values[c.key])}>{c.label}</button>}
              </For>
            </div>
          </Show>
          <Show when={props.states?.length}>
            <span class="label">Hold state</span>
            <div class="ds-toggles">
              <For each={props.states}>
                {(s) => <button type="button" class="btn btn-sm" aria-pressed={forced().includes(s)} onClick={() => flip(s)}>{STATE_LABEL[s]}</button>}
              </For>
            </div>
          </Show>
        </div>
        <CodeBar code={props.code(values)} />
      </div>
    </Section>
  );
}
