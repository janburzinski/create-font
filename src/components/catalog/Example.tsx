import { Show, createSignal, createUniqueId, type JSX } from "solid-js";
import { Icon } from "../ui/Icon";
import { copyText } from "../../lib/catalog/code";

export function Section(props: { title: string; note?: string; children: JSX.Element }) {
  return (
    <section class="ds-section">
      <h2>{props.title}</h2>
      <Show when={props.note}><p>{props.note}</p></Show>
      {props.children}
    </section>
  );
}

/** "Show code" under a preview, with a copy button. */
export function CodeBar(props: { code: string }) {
  const [open, setOpen] = createSignal(false);
  const id = createUniqueId();
  return (
    <>
      <div class="ds-code-bar">
        <button type="button" class="btn btn-ghost btn-sm ds-code-toggle" aria-expanded={open()} aria-controls={id} onClick={() => setOpen(!open())}>
          <Icon name="right" />
          {open() ? "Hide code" : "Show code"}
        </button>
        <button type="button" class="btn btn-ghost btn-sm btn-icon" aria-label="Copy code" title="Copy code" onClick={() => void copyText(props.code, "Code")}>
          <Icon name="copy" />
        </button>
      </div>
      <Show when={open()}>
        <pre id={id} class="ds-code"><code>{props.code}</code></pre>
      </Show>
    </>
  );
}

/** A titled preview of one use of a component, with its code. */
export function Example(props: { title: string; note?: string; code?: string; layout?: "center" | "column"; children: JSX.Element }) {
  return (
    <Section title={props.title} note={props.note}>
      <div class="ds-card">
        <div class={`ds-stage ${props.layout ?? ""}`}>{props.children}</div>
        <Show when={props.code}><CodeBar code={props.code!} /></Show>
      </div>
    </Section>
  );
}
