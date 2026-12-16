import { For, Show, createSignal, createUniqueId } from "solid-js";
import { Button } from "../../ui/Button";
import { Menu, MenuItems } from "../../ui/Menu";
import { Popover } from "../../ui/Popover";
import { Modal } from "../../ui/Modal";
import { Input } from "../../ui/Input";
import { Icon } from "../../ui/Icon";
import { Example } from "../Example";
import { Playground } from "../Playground";
import { toast } from "../../../lib/app/toasts";
import type { MenuEntry } from "../../../types/ui";

const opt = (...list: [string, string][]) => list.map(([value, label]) => ({ value, label }));
const noop = () => {};

/* ---------- Menu ---------- */

function menuEntries(v: { icons: boolean; hints: boolean; heading: boolean; choices: boolean; disabled: boolean }, choice = "dark", pick: (c: string) => void = noop): MenuEntry[] {
  const list: MenuEntry[] = [];
  if (v.heading) list.push({ heading: "jan@example.com" });
  list.push(
    { label: "Duplicate", icon: v.icons ? "copy" : undefined, hint: v.hints ? "⌘D" : undefined, onSelect: noop },
    { label: "Download image", icon: v.icons ? "download" : undefined, onSelect: noop },
    { label: "Version history", icon: v.icons ? "history" : undefined, hint: v.hints ? "⌘Y" : undefined, disabled: v.disabled, onSelect: noop },
  );
  if (v.choices) {
    list.push({ separator: true }, { heading: "Theme" });
    for (const [value, label, icon] of [["system", "System", "monitor"], ["light", "Light", "sun"], ["dark", "Dark", "moon"]] as const) {
      list.push({ label, icon: v.icons ? icon : undefined, checked: choice === value, onSelect: () => pick(value) });
    }
  }
  list.push({ separator: true }, { label: "Delete font", icon: v.icons ? "trash" : undefined, onSelect: noop });
  return list;
}

function LiveMenu() {
  const [open, setOpen] = createSignal(false);
  const [choice, setChoice] = createSignal("dark");
  let button!: HTMLButtonElement;
  return (
    <>
      <Button ref={button} icon="more" open={open()} aria-haspopup="menu" aria-expanded={open()} onClick={() => setOpen(!open())}>
        Open menu
      </Button>
      <Show when={open()}>
        <Menu anchor={button} label="Font" anchorToggles items={menuEntries({ icons: true, hints: true, heading: false, choices: true, disabled: false }, choice(), setChoice)} onClose={() => setOpen(false)} />
      </Show>
    </>
  );
}

export function MenuPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "toggle", key: "icons", label: "Icons" },
          { kind: "toggle", key: "hints", label: "Shortcuts" },
          { kind: "toggle", key: "heading", label: "Heading" },
          { kind: "toggle", key: "choices", label: "Choices" },
          { kind: "toggle", key: "disabled", label: "Disabled item" },
        ]}
        initial={{ icons: true, hints: true, heading: false, choices: false, disabled: false }}
        states={["hover", "focus"]}
        target=".menu-item:first-of-type"
        render={(v) => (
          <div class="menu ds-static" role="menu" aria-label="Example">
            <MenuItems items={menuEntries({ icons: !!v.icons, hints: !!v.hints, heading: !!v.heading, choices: !!v.choices, disabled: !!v.disabled })} />
          </div>
        )}
        code={(v) => `<Menu anchor={button} label="Font" onClose={close} items={[
${v.heading ? `  { heading: "jan@example.com" },\n` : ""}  { label: "Duplicate"${v.icons ? `, icon: "copy"` : ""}${v.hints ? `, hint: "⌘D"` : ""}, onSelect: duplicate },
  { label: "Download image"${v.icons ? `, icon: "download"` : ""}, onSelect: download },
  { label: "Version history"${v.icons ? `, icon: "history"` : ""}${v.hints ? `, hint: "⌘Y"` : ""}${v.disabled ? ", disabled: true" : ""}, onSelect: openHistory },
${v.choices ? `  { separator: true },
  { heading: "Theme" },
  { label: "System", checked: pref() === "system", onSelect: () => setPref("system") },
  …
` : ""}  { separator: true },
  { label: "Delete font"${v.icons ? `, icon: "trash"` : ""}, onSelect: remove },
]} />`}
      />
      <Example
        title="Live"
        note="Opens under its button, right-aligned, and flips upward when there's no room. Arrow keys move, Home and End jump, Esc closes and returns focus to the button."
        code={`<Button ref={button} icon="more" open={open()} aria-haspopup="menu" aria-expanded={open()} onClick={toggle}>Open menu</Button>
<Show when={open()}>
  <Menu anchor={button} label="Font" anchorToggles items={items} onClose={close} />
</Show>`}
      >
        <LiveMenu />
      </Example>
    </>
  );
}

/* ---------- Popover ---------- */

function ConfirmBody(props: { title: string; sub: boolean; destructive: boolean; onCancel?: () => void; titleId?: string }) {
  return (
    <>
      <p class="confirm-title" id={props.titleId}>{props.title || "Delete “Untitled”?"}</p>
      <Show when={props.sub}><p class="confirm-sub">Its history goes too. This can't be undone.</p></Show>
      <div class="confirm-actions">
        <Button size="sm" onClick={() => props.onCancel?.()}>Cancel</Button>
        <Button size="sm" variant={props.destructive ? "destructive" : "primary"} onClick={() => props.onCancel?.()}>{props.destructive ? "Delete" : "Confirm"}</Button>
      </div>
    </>
  );
}

function LivePopover() {
  const [open, setOpen] = createSignal(false);
  const id = createUniqueId();
  let button!: HTMLButtonElement;
  return (
    <>
      <Button ref={button} variant="danger" icon="trash" open={open()} aria-expanded={open()} onClick={() => setOpen(!open())}>Delete font</Button>
      <Show when={open()}>
        <Popover anchor={button} labelledby={id} onClose={() => setOpen(false)}>
          <ConfirmBody titleId={id} title="Delete “Untitled”?" sub destructive onCancel={() => { setOpen(false); button.focus(); }} />
        </Popover>
      </Show>
    </>
  );
}

export function PopoverPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "text", key: "title", label: "Title" },
          { kind: "toggle", key: "sub", label: "Description" },
          { kind: "toggle", key: "destructive", label: "Destructive" },
        ]}
        initial={{ title: "Delete “Untitled”?", sub: true, destructive: true }}
        states={["hover", "focus"]}
        target=".confirm-actions .btn:last-child"
        render={(v) => <div class="popover ds-static" role="group" aria-label="Example"><ConfirmBody title={String(v.title)} sub={!!v.sub} destructive={!!v.destructive} /></div>}
        code={(v) => `<Popover anchor={button} labelledby="confirm-title" onClose={close}>
  <p class="confirm-title" id="confirm-title">${v.title}</p>
${v.sub ? `  <p class="confirm-sub">Its history goes too. This can't be undone.</p>\n` : ""}  <div class="confirm-actions">
    <Button size="sm" onClick={close}>Cancel</Button>
    <Button size="sm" variant="${v.destructive ? "destructive" : "primary"}" onClick={confirm}>${v.destructive ? "Delete" : "Confirm"}</Button>
  </div>
</Popover>`}
      />
      <Example
        title="Live"
        note="Doesn't block the page: clicking elsewhere, tabbing out or pressing Esc closes it. Use a dialog instead when the task needs more than a sentence and two buttons."
        code={`<Show when={open()}>
  <Popover anchor={button} labelledby="confirm-title" onClose={close}>…</Popover>
</Show>`}
      >
        <LivePopover />
      </Example>
    </>
  );
}

/* ---------- Dialog ---------- */

function DialogBody(props: { titleId?: string; sub: boolean; body: string; foot: boolean; onClose?: () => void }) {
  const [start, setStart] = createSignal("template");
  return (
    <>
      <div class="modal-head">
        <h2 id={props.titleId}>New font</h2>
        <Show when={props.sub}><p>Start from the built-in letters or from nothing.</p></Show>
      </div>
      <div class="modal-body">
        <label class="auth-field"><span class="label">Name</span><Input value="Untitled" /></label>
        <Show when={props.body === "choices"}>
          <div class="choice-grid">
            <button type="button" class="choice" aria-pressed={start() === "template"} onClick={() => setStart("template")}><b>Template</b><span>Every letter drawn, ready to shape.</span></button>
            <button type="button" class="choice" aria-pressed={start() === "blank"} onClick={() => setStart("blank")}><b>Blank</b><span>Empty letters to draw yourself.</span></button>
          </div>
        </Show>
      </div>
      <Show when={props.foot}>
        <div class="modal-foot">
          <Button onClick={() => props.onClose?.()}>Cancel</Button>
          <Button variant="primary" onClick={() => props.onClose?.()}>Create font</Button>
        </div>
      </Show>
    </>
  );
}

function LiveDialog() {
  const [open, setOpen] = createSignal(false);
  const id = createUniqueId();
  return (
    <>
      <Button icon="plus" onClick={() => setOpen(true)}>New font</Button>
      <Modal open={open()} onClose={() => setOpen(false)} labelledby={id}>
        <DialogBody titleId={id} sub body="choices" foot onClose={() => setOpen(false)} />
      </Modal>
    </>
  );
}

export function DialogPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "choice", key: "body", label: "Body", options: opt(["field", "A field"], ["choices", "Field and choices"]) },
          { kind: "toggle", key: "sub", label: "Description" },
          { kind: "toggle", key: "foot", label: "Footer" },
        ]}
        initial={{ body: "choices", sub: true, foot: true }}
        render={(v) => <dialog open class="modal ds-static" aria-label="Example"><DialogBody sub={!!v.sub} body={String(v.body)} foot={!!v.foot} /></dialog>}
        code={(v) => `<Modal open={open()} onClose={close} labelledby="new-font">
  <div class="modal-head">
    <h2 id="new-font">New font</h2>
${v.sub ? "    <p>Start from the built-in letters or from nothing.</p>\n" : ""}  </div>
  <div class="modal-body">
    <label class="auth-field"><span class="label">Name</span><Input value={name()} /></label>
${v.body === "choices" ? `    <div class="choice-grid">
      <button class="choice" aria-pressed={start() === "template"}>…</button>
      <button class="choice" aria-pressed={start() === "blank"}>…</button>
    </div>\n` : ""}  </div>
${v.foot ? `  <div class="modal-foot">
    <Button onClick={close}>Cancel</Button>
    <Button variant="primary" onClick={create}>Create font</Button>
  </div>\n` : ""}</Modal>`}
      />
      <Example
        title="Live"
        note="A real modal: the page behind can't be reached, Esc or clicking the backdrop closes it, and focus returns to the button."
        code={`<Button icon="plus" onClick={() => setOpen(true)}>New font</Button>
<Modal open={open()} onClose={() => setOpen(false)} labelledby="new-font">…</Modal>`}
      >
        <LiveDialog />
      </Example>
    </>
  );
}

/* ---------- Toast ---------- */

function StaticToast(props: { text: string; error: boolean; action: boolean }) {
  return (
    <div data-sonner-toaster data-sonner-theme="dark" class="ds-toaster">
      <div class="toast ds-toast" classList={{ error: props.error }} data-sonner-toast data-expanded="true" data-front="true" role="status">
        <div data-content><div data-title>{props.text || "Saved"}</div></div>
        <Show when={props.action}><button type="button" data-button>Undo</button></Show>
        <button type="button" data-close-button aria-label="Dismiss"><Icon name="x" /></button>
      </div>
    </div>
  );
}

export function ToastPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "text", key: "text", label: "Message" },
          { kind: "choice", key: "tone", label: "Tone", options: opt(["info", "Info"], ["error", "Error"]) },
          { kind: "toggle", key: "action", label: "Action" },
        ]}
        initial={{ text: "Deleted “Untitled”", tone: "info", action: true }}
        states={["hover", "focus"]}
        target="[data-button], [data-close-button]"
        render={(v) => <StaticToast text={String(v.text)} error={v.tone === "error"} action={!!v.action} />}
        code={(v) => `toast("${v.text}"${v.tone === "error" || v.action ? `, "${v.tone}"` : ""}${v.action ? `, { label: "Undo", run: undo }` : ""});`}
      />
      <Example
        title="Live"
        note="At most three show at once. Info stays 4 seconds, errors 7 and play the error sound. Hover to keep them, swipe or press ⌥T to reach them."
        code={`toast("Saved");
toast("Couldn't save · retrying", "error");
toast("Deleted “Untitled”", "info", { label: "Undo", run: undo });`}
      >
        <Button onClick={() => toast("Saved")}>Info</Button>
        <Button onClick={() => toast("Couldn't save · retrying", "error")}>Error</Button>
        <Button onClick={() => toast("Deleted “Untitled”", "info", { label: "Undo", run: () => toast("Restored “Untitled”") })}>With an action</Button>
      </Example>
    </>
  );
}

/* ---------- Choice card ---------- */

export function ChoicePage() {
  const [start, setStart] = createSignal("template");
  return (
    <>
      <Playground
        controls={[
          { kind: "text", key: "title", label: "Title" },
          { kind: "toggle", key: "sub", label: "Description" },
          { kind: "toggle", key: "selected", label: "Selected" },
        ]}
        initial={{ title: "Template", sub: true, selected: true }}
        states={["hover", "focus"]}
        target=".choice"
        render={(v) => (
          <div class="ds-choice-one">
            <button type="button" class="choice" aria-pressed={!!v.selected}>
              <b>{String(v.title) || "Template"}</b>
              <Show when={v.sub}><span>Every letter drawn, ready to shape.</span></Show>
            </button>
          </div>
        )}
        code={(v) => `<button type="button" class="choice" aria-pressed={${v.selected ? "true" : "false"}}>
  <b>${v.title}</b>
${v.sub ? "  <span>Every letter drawn, ready to shape.</span>\n" : ""}</button>`}
      />
      <Example
        title="A pair"
        note="Two or three options, side by side, one selected. Better than a segmented control when each option needs a sentence."
        code={`<div class="choice-grid">
  <button class="choice" aria-pressed={start() === "template"} onClick={() => setStart("template")}>…</button>
  <button class="choice" aria-pressed={start() === "blank"} onClick={() => setStart("blank")}>…</button>
</div>`}
      >
        <div class="choice-grid ds-grow">
          <For each={[["template", "Template", "Every letter drawn, ready to shape."], ["blank", "Blank", "Empty letters to draw yourself."]] as const}>
            {([value, title, sub]) => (
              <button type="button" class="choice" aria-pressed={start() === value} onClick={() => setStart(value)}>
                <b>{title}</b>
                <span>{sub}</span>
              </button>
            )}
          </For>
        </div>
      </Example>
    </>
  );
}

/* ---------- Status ---------- */

export function StatusPage() {
  return (
    <>
      <Playground
        controls={[{ kind: "choice", key: "kind", label: "Indicator", options: opt(["agent", "Agent working"], ["offline", "Offline"], ["error", "Couldn't save"], ["conflict", "Conflict"]) }]}
        initial={{ kind: "agent" }}
        states={["hover", "focus"]}
        target=".save-state .btn"
        render={(v) => v.kind === "agent"
          ? <span class="agent-chip" role="status"><span class="agent-dot" aria-hidden="true" />Agent working</span>
          : (
            <span class="save-state" role="status">
              <span class="dot" />
              {v.kind === "offline" ? "Offline · changes stay on this device" : v.kind === "error" ? "Couldn't save · retrying" : "Changed on another device"}
              <Show when={v.kind === "conflict"}>
                <Button size="sm">Load latest</Button>
                <Button size="sm">Keep mine</Button>
              </Show>
            </span>
          )}
        code={(v) => v.kind === "agent"
          ? `<span class="agent-chip" role="status"><span class="agent-dot" aria-hidden="true" />Agent working</span>`
          : `<span class="save-state" role="status" aria-live="polite">
  <span class="dot" />${v.kind === "offline" ? "Offline · changes stay on this device" : v.kind === "error" ? "Couldn't save · retrying" : "Changed on another device"}${v.kind === "conflict" ? `
  <Button size="sm">Load latest</Button>
  <Button size="sm">Keep mine</Button>` : ""}
</span>`}
      />
      <Example
        title="In the top bar"
        note="Saving is silent when it works. Only a problem shows, in red, next to undo and redo."
      >
        <div class="ds-topbar">
          <span class="agent-chip" role="status"><span class="agent-dot" aria-hidden="true" />Agent working</span>
          <span class="spacer" />
          <span class="save-state" role="status"><span class="dot" />Offline · changes stay on this device</span>
          <Button variant="ghost" size="sm" icon="undo" iconOnly>Undo</Button>
          <Button variant="ghost" size="sm" icon="redo" iconOnly>Redo</Button>
        </div>
      </Example>
    </>
  );
}
