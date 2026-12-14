import { For, createSignal, type JSX } from "solid-js";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Kbd } from "../../ui/Kbd";
import { Segmented } from "../../ui/Segmented";
import { RulerSlider } from "../../ui/RulerSlider";
import { MenuItems } from "../../ui/Menu";
import { Icon } from "../../ui/Icon";
import { onPageLink, pageHref } from "../../../lib/catalog/router";

function Tile(props: { slug: string; title: string; wide?: boolean; children: JSX.Element }) {
  return (
    <div class="ds-tile" classList={{ wide: props.wide }}>
      <div class="ds-tile-preview" inert>{props.children}</div>
      <div class="ds-tile-name">
        <a href={pageHref(props.slug)} onClick={(e) => onPageLink(e, props.slug)}>{props.title}</a>
        <Icon name="right" />
      </div>
    </div>
  );
}

export function Intro() {
  const [weight, setWeight] = createSignal(560);
  return (
    <div class="ds-page">
      <header class="ds-head ds-hero">
        <h1>create design system</h1>
        <p>The pieces the font editor is built from, each on its own page with every variant and state. Pick one in the sidebar, or press <Kbd>/</Kbd> to search.</p>
      </header>
      <div class="ds-tiles">
        <Tile slug="button" title="Button">
          <Button variant="primary" icon="download">Export .otf</Button>
          <Button icon="eye">Preview</Button>
        </Tile>
        <Tile slug="ruler" title="Ruler slider" wide>
          <div class="ds-tile-ruler"><RulerSlider label="Weight" value={weight()} min={100} max={900} step={10} def={400} onInput={setWeight} /></div>
        </Tile>
        <Tile slug="segmented" title="Segmented control">
          <Segmented label="Theme" value="light" onChange={() => {}} options={[{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
        </Tile>
        <Tile slug="menu" title="Menu">
          <div class="menu ds-static ds-tile-menu" role="presentation">
            <MenuItems items={[{ label: "Duplicate", icon: "copy", hint: "⌘D", onSelect: () => {} }, { label: "Version history", icon: "history", onSelect: () => {} }, { separator: true }, { label: "Delete font", icon: "trash", onSelect: () => {} }]} />
          </div>
        </Tile>
        <Tile slug="input" title="Input">
          <label class="auth-field ds-field"><span class="label">Font name</span><Input value="Untitled" /></label>
        </Tile>
        <Tile slug="colors" title="Colors">
          <div class="ds-tile-swatches">
            <For each={["bg", "panel-2", "line-strong", "text", "accent", "ink"]}>{(t) => <i style={{ background: `var(--${t})` }} />}</For>
          </div>
        </Tile>
        <Tile slug="icons" title="Icons">
          <div class="ds-tile-icons">
            <For each={["select", "pen", "pencil", "eraser", "sliders", "points", "type", "history"]}>{(n) => <Icon name={n} />}</For>
          </div>
        </Tile>
        <Tile slug="kbd" title="Kbd and chip">
          <span class="ds-prose">Hold <Kbd>⇧</Kbd> for 45°</span>
        </Tile>
      </div>
    </div>
  );
}
