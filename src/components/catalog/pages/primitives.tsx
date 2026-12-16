import { For, Show, createSignal } from "solid-js";
import { Button } from "../../ui/Button";
import { Input, Textarea } from "../../ui/Input";
import { Kbd } from "../../ui/Kbd";
import { Chip } from "../../ui/Chip";
import { Spinner } from "../../ui/Spinner";
import { Segmented } from "../../ui/Segmented";
import { RulerSlider } from "../../ui/RulerSlider";
import { Icon } from "../../ui/Icon";
import { Example } from "../Example";
import { Playground } from "../Playground";
import { jsx } from "../../../lib/catalog/code";
import type { ButtonSize, ButtonVariant } from "../../../types/ui";

const opt = (...list: [string, string][]) => list.map(([value, label]) => ({ value, label }));

/* ---------- Button ---------- */

export function ButtonPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "choice", key: "variant", label: "Variant", options: opt(["default", "Default"], ["primary", "Primary"], ["ghost", "Ghost"], ["danger", "Danger"], ["destructive", "Destructive"]) },
          { kind: "choice", key: "size", label: "Size", options: opt(["sm", "Small"], ["md", "Medium"], ["lg", "Large"]) },
          { kind: "choice", key: "icon", label: "Icon", options: opt(["none", "None"], ["start", "Leading"], ["end", "Trailing"], ["only", "Icon only"]) },
          { kind: "text", key: "label", label: "Label" },
          { kind: "toggle", key: "pressed", label: "On (pressed)" },
          { kind: "toggle", key: "open", label: "Menu open" },
          { kind: "toggle", key: "disabled", label: "Disabled" },
        ]}
        initial={{ variant: "default", size: "md", icon: "start", label: "Export", pressed: false, open: false, disabled: false }}
        states={["hover", "focus", "active"]}
        target=".btn"
        render={(v) => (
          <Button
            variant={v.variant as ButtonVariant}
            size={v.size as ButtonSize}
            icon={v.icon === "start" || v.icon === "only" ? "download" : undefined}
            iconEnd={v.icon === "end" ? "right" : undefined}
            iconOnly={v.icon === "only"}
            pressed={v.pressed ? true : undefined}
            open={!!v.open}
            disabled={!!v.disabled}
          >
            {String(v.label) || "Button"}
          </Button>
        )}
        code={(v) => jsx("Button", {
          variant: v.variant !== "default" && v.variant,
          size: v.size !== "md" && v.size,
          icon: (v.icon === "start" || v.icon === "only") && "download",
          iconEnd: v.icon === "end" && "right",
          iconOnly: v.icon === "only",
          pressed: v.pressed,
          open: v.open,
          disabled: v.disabled,
        }, String(v.label) || "Button")}
      />
      <Example
        title="Variants"
        note="Default for most actions. Primary for the one main action of a view, at most one. Ghost in dense toolbars. Danger for a destructive choice in a list; Destructive to confirm it."
        code={`<Button>Default</Button>
<Button variant="primary">Primary</Button>
<Button variant="ghost">Ghost</Button>
<Button variant="danger">Danger</Button>
<Button variant="destructive">Destructive</Button>`}
      >
        <Button>Default</Button>
        <Button variant="primary">Primary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button variant="destructive">Destructive</Button>
      </Example>
      <Example
        title="Sizes"
        note="Small (28px) in panels and toolbars, which is most of the app. Medium (32px) in the top bar and dialogs. Large (36px) for page-level calls to action."
        code={`<Button size="sm">Small</Button>
<Button>Medium</Button>
<Button size="lg">Large</Button>`}
      >
        <Button size="sm">Small</Button>
        <Button>Medium</Button>
        <Button size="lg">Large</Button>
      </Example>
      <Example
        title="With an icon"
        note="Icons sit before the label and dim until hover. A trailing chevron means the button opens something."
        code={`<Button variant="primary" icon="download">Export .otf</Button>
<Button icon="eye">Preview</Button>
<Button icon="history">History</Button>
<Button size="sm" iconEnd="right">More</Button>`}
      >
        <Button variant="primary" icon="download">Export .otf</Button>
        <Button icon="eye">Preview</Button>
        <Button icon="history">History</Button>
        <Button size="sm" iconEnd="right">More</Button>
      </Example>
      <Example
        title="Icon only"
        note="Square. Always pass a label: it becomes the accessible name. Add a title so mouse users see it too."
        code={`<Button variant="ghost" size="sm" icon="undo" iconOnly title="Undo (⌘Z)">Undo</Button>
<Button variant="ghost" size="sm" icon="redo" iconOnly title="Redo (⇧⌘Z)">Redo</Button>
<Button size="sm" icon="plus" iconOnly>Add</Button>
<Button icon="more" iconOnly>More</Button>`}
      >
        <Button variant="ghost" size="sm" icon="undo" iconOnly title="Undo (⌘Z)">Undo</Button>
        <Button variant="ghost" size="sm" icon="redo" iconOnly title="Redo (⇧⌘Z)">Redo</Button>
        <Button size="sm" icon="plus" iconOnly title="Add">Add</Button>
        <Button icon="more" iconOnly title="More">More</Button>
      </Example>
      <Example
        title="States"
        note="On is for toggles (aria-pressed). Menu open keeps the button lit while its menu shows. Disabled fades to 40%."
        code={`<Button>Default</Button>
<Button pressed>On</Button>
<Button open icon="more">Menu open</Button>
<Button disabled>Disabled</Button>
<Button variant="primary" disabled>Disabled</Button>`}
      >
        <Button>Default</Button>
        <Button pressed>On</Button>
        <Button open icon="more">Menu open</Button>
        <Button disabled>Disabled</Button>
        <Button variant="primary" disabled>Disabled</Button>
      </Example>
    </>
  );
}

/* ---------- Segmented ---------- */

const THEMES = [{ value: "system", label: <><Icon name="monitor" />System</> }, { value: "light", label: <><Icon name="sun" />Light</> }, { value: "dark", label: <><Icon name="moon" />Dark</> }];

function SegDemo(props: { count: number; icons: boolean }) {
  const all = [["design", "Design", "sliders"], ["glyphs", "Glyphs", "points"], ["write", "Write", "pencil"], ["test", "Test", "type"]] as const;
  const [value, setValue] = createSignal<string>("design");
  const options = () => all.slice(0, props.count).map(([v, l, i]) => ({ value: v, label: props.icons ? <><Icon name={i} />{l}</> : l }));
  return <Segmented label="Section" value={value()} options={options()} onChange={setValue} />;
}

export function SegmentedPage() {
  const [themeValue, setThemeValue] = createSignal("system");
  const [tool, setTool] = createSignal("select");
  return (
    <>
      <Playground
        controls={[
          { kind: "choice", key: "count", label: "Count", options: opt(["2", "Two"], ["3", "Three"], ["4", "Four"]) },
          { kind: "toggle", key: "icons", label: "Icons" },
        ]}
        initial={{ count: "3", icons: false }}
        states={["hover", "focus"]}
        target=".seg button:not([aria-pressed='true'])"
        render={(v) => <SegDemo count={Number(v.count)} icons={!!v.icons} />}
        code={(v) => `<Segmented
  label="Section"
  value={section()}
  onChange={setSection}
  options={[
${["Design", "Glyphs", "Write", "Test"].slice(0, Number(v.count)).map((l) => `    { value: "${l.toLowerCase()}", label: ${v.icons ? `<><Icon name="…" />${l}</>` : `"${l}"`} },`).join("\n")}
  ]}
/>`}
      />
      <Example
        title="With icons"
        note="Use icons when they add recognition, as in the theme switcher. The label stays."
        code={`<Segmented label="Theme" value={pref()} onChange={setPref} options={[
  { value: "system", label: <><Icon name="monitor" />System</> },
  { value: "light", label: <><Icon name="sun" />Light</> },
  { value: "dark", label: <><Icon name="moon" />Dark</> },
]} />`}
      >
        <Segmented label="Theme" value={themeValue()} options={THEMES} onChange={setThemeValue} />
      </Example>
      <Example
        title="Icons only"
        note="For tools, where each segment also has a shortcut. Give every option a title."
        code={`<Segmented label="Tool" value={tool()} onChange={setTool} options={[
  { value: "select", label: <Icon name="select" />, title: "Select (V)" },
  …
]} />`}
      >
        <Segmented
          label="Tool"
          value={tool()}
          onChange={setTool}
          options={[
            { value: "select", label: <Icon name="select" />, title: "Select (V)" },
            { value: "pen", label: <Icon name="pen" />, title: "Pen (P)" },
            { value: "draw", label: <Icon name="pencil" />, title: "Draw (D)" },
            { value: "erase", label: <Icon name="eraser" />, title: "Erase (E)" },
          ]}
        />
      </Example>
    </>
  );
}

/* ---------- Input ---------- */

export function InputPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "text", key: "value", label: "Value" },
          { kind: "text", key: "placeholder", label: "Placeholder" },
          { kind: "toggle", key: "label", label: "Label" },
          { kind: "toggle", key: "help", label: "Help text" },
          { kind: "toggle", key: "numeric", label: "Numeric" },
          { kind: "toggle", key: "multiline", label: "Multiline" },
        ]}
        initial={{ value: "", placeholder: "My font", label: true, help: false, numeric: false, multiline: false }}
        states={["focus"]}
        target=".input"
        render={(v) => {
          const field = v.multiline
            ? <Textarea rows={3} placeholder={String(v.placeholder)} value={String(v.value)} aria-label={v.label ? undefined : "Example"} />
            : <Input numeric={!!v.numeric} placeholder={String(v.placeholder)} value={String(v.value)} aria-label={v.label ? undefined : "Example"} />;
          return (
            <label class="auth-field ds-field">
              <Show when={v.label}><span class="label">{v.numeric ? "Left side" : "Font name"}</span></Show>
              {field}
              <Show when={v.help}><span class="help">{v.numeric ? "In font units." : "Shown in the library and in exported files."}</span></Show>
            </label>
          );
        }}
        code={(v) => {
          const input = v.multiline
            ? jsx("Textarea", { rows: 3, placeholder: v.placeholder, value: v.value })
            : jsx("Input", { numeric: v.numeric, placeholder: v.placeholder, value: v.value });
          if (!v.label && !v.help) return input;
          return `<label class="auth-field">
${v.label ? `  <span class="label">${v.numeric ? "Left side" : "Font name"}</span>\n` : ""}  ${input}
${v.help ? `  <span class="help">${v.numeric ? "In font units." : "Shown in the library and in exported files."}</span>\n` : ""}</label>`;
        }}
      />
      <Example
        title="With a label"
        note="Wrap the label and field in one label element: clicking the label focuses the field, and screen readers read them together."
        layout="column"
        code={`<label class="auth-field">
  <span class="label">Email</span>
  <Input type="email" autocomplete="username" />
</label>`}
      >
        <label class="auth-field ds-field"><span class="label">Email</span><Input type="email" placeholder="you@example.com" /></label>
        <label class="auth-field ds-field"><span class="label">Password</span><Input type="password" value="correct-horse" /><span class="help">At least 10 characters.</span></label>
      </Example>
      <Example
        title="Numbers"
        note="Mono, right-aligned, 72px wide: for exact values next to a label, like the glyph inspector's bearings."
        code={`<Input numeric type="number" value={0} aria-label="Left side" />`}
      >
        <div class="ds-num-row"><span class="muted">Left side</span><Input numeric type="number" value={0} aria-label="Left side" /></div>
        <div class="ds-num-row"><span class="muted">Right side</span><Input numeric type="number" value={24} aria-label="Right side" /></div>
      </Example>
      <Example title="Multiline" note="Grows only when dragged. Used for the Test view's sample text." layout="column" code={`<Textarea rows={3} value={text()} />`}>
        <Textarea rows={3} aria-label="Sample text" value="Sphinx of black quartz, judge my vow." />
      </Example>
    </>
  );
}

/* ---------- Ruler slider ---------- */

function RulerDemo(props: { label: string; unit: string; def: boolean; fine: boolean }) {
  const [value, setValue] = createSignal(props.fine ? 1 : 500);
  return (
    <div class="ds-ruler">
      <RulerSlider
        label={props.label || "Weight"}
        value={value()}
        min={props.fine ? 0.5 : 100}
        max={props.fine ? 1.5 : 900}
        step={props.fine ? 0.01 : 10}
        unit={props.unit === "none" ? undefined : props.unit}
        def={props.def ? (props.fine ? 1 : 400) : undefined}
        onInput={setValue}
      />
    </div>
  );
}

export function RulerPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "text", key: "label", label: "Label" },
          { kind: "choice", key: "unit", label: "Unit", options: opt(["none", "None"], ["×", "×"], ["°", "°"]) },
          { kind: "toggle", key: "def", label: "Default marker" },
          { kind: "toggle", key: "fine", label: "Fine steps" },
        ]}
        initial={{ label: "Weight", unit: "none", def: true, fine: false }}
        states={["hover", "focus"]}
        target=".ruler-track, .ruler-track input"
        render={(v) => <RulerDemo label={String(v.label)} unit={String(v.unit)} def={!!v.def} fine={!!v.fine} />}
        code={(v) => jsx("RulerSlider", {
          label: String(v.label) || "Weight",
          value: "{weight()}",
          min: v.fine ? 0.5 : 100,
          max: v.fine ? 1.5 : 900,
          step: v.fine ? 0.01 : 10,
          unit: v.unit !== "none" && v.unit,
          def: v.def ? (v.fine ? 1 : 400) : undefined,
          onInput: "{setWeight}",
        }).replace(/"\{(.*?)\}"/g, "{$1}")}
      />
      <Example
        title="How it works"
        note="Drag or click anywhere on the ruler. Hold Shift for fine steps, double-click to return to the default (the blue tick), or focus it and use the arrow keys. It ticks softly as the value crosses the ruler's marks."
        layout="column"
      >
        <RulerDemo label="Contrast" unit="×" def fine />
      </Example>
    </>
  );
}

/* ---------- Kbd and chip ---------- */

export function KbdPage() {
  return (
    <>
      <Playground
        controls={[
          { kind: "choice", key: "kind", label: "Kind", options: opt(["kbd", "Key"], ["chip", "Chip"]) },
          { kind: "text", key: "text", label: "Text" },
        ]}
        initial={{ kind: "kbd", text: "⌘Z" }}
        render={(v) => (v.kind === "kbd" ? <Kbd>{String(v.text)}</Kbd> : <Chip>{String(v.text)}</Chip>)}
        code={(v) => jsx(v.kind === "kbd" ? "Kbd" : "Chip", {}, String(v.text))}
      />
      <Example title="Keys in help text" note="Inline with the sentence that explains the shortcut. One key per Kbd." code={`Hold <Kbd>⌥</Kbd> to place it freely.`}>
        <p class="ds-prose"><Kbd>V</Kbd> select · <Kbd>P</Kbd> pen · <Kbd>D</Kbd> draw · <Kbd>E</Kbd> erase. Hold <Kbd>⌥</Kbd> to place a point freely, <Kbd>⇧</Kbd> to keep it at 45°.</p>
      </Example>
      <Example title="Chips" note="Short values that aren't controls: code points, multipliers, counts." code={`<Chip>U+0048</Chip>`}>
        <Chip>U+0048</Chip>
        <Chip>1.00×</Chip>
        <Chip>290 glyphs</Chip>
      </Example>
    </>
  );
}

/* ---------- Panel ---------- */

export function PanelPage() {
  return (
    <>
      <Example
        title="Card"
        note="A panel with a title and a line of description. Panels sit on the page colour and are separated by a 1px line, not a shadow."
        code={`<div class="panel ds-panel-demo">
  <Icon name="bot" />
  <b class="card-title">Edit letters</b>
  <span class="card-sub">Agents can change any glyph while you watch.</span>
</div>`}
      >
        <div class="ds-panels">
          <For each={[["bot", "Edit letters", "Agents can change any glyph while you watch."], ["download", "Export", "OTF for desktop apps, WOFF2 for the web."], ["history", "History", "Every saved version, a click away."]] as const}>
            {([icon, title, sub]) => (
              <div class="panel ds-panel-demo">
                <Icon name={icon} />
                <b class="card-title">{title}</b>
                <span class="card-sub">{sub}</span>
              </div>
            )}
          </For>
        </div>
      </Example>
      <Example
        title="List"
        note="Rows inside a panel, divided by the same line."
        layout="column"
        code={`<ul class="apps-list">
  <li class="apps-row">…</li>
</ul>`}
      >
        <ul class="apps-list">
          <For each={[["Claude", "Connected 2 days ago"], ["Cursor", "Connected today"]] as const}>
            {([name, when]) => (
              <li class="apps-row">
                <span class="apps-info"><b>{name}</b><span class="muted">{when}</span></span>
                <Button size="sm" variant="danger">Disconnect</Button>
              </li>
            )}
          </For>
        </ul>
      </Example>
    </>
  );
}

/* ---------- Spinner ---------- */

export function SpinnerPage() {
  const [shown, setShown] = createSignal(true);
  const replay = () => { setShown(false); requestAnimationFrame(() => setShown(true)); };
  return (
    <>
      <Example title="Default" code={`<Spinner label="Loading fonts" />`}>
        <Spinner label="Loading" />
      </Example>
      <Example
        title="In a loading view"
        note="Inside .center-fill the spinner waits 250 ms before it fades in, so a quick load shows nothing at all."
        code={`<div class="center-fill"><Spinner /></div>`}
      >
        <div class="ds-loading">
          <Show when={shown()}><div class="center-fill"><Spinner /></div></Show>
        </div>
        <Button size="sm" icon="reset" onClick={replay}>Replay</Button>
      </Example>
    </>
  );
}
