import { For, Show, createMemo, createSignal } from "solid-js";
import { Icon, ICON_NAMES } from "../../ui/Icon";
import { Input } from "../../ui/Input";
import { Section } from "../Example";
import { theme } from "../../../lib/app/theme";
import { copyText } from "../../../lib/catalog/code";
import { COLOR_GROUPS, MOTION, RADII, SHADOWS, TYPE_SCALE } from "../../../constants/catalog";

/** A token's value in the current theme. */
const tokenValue = (token: string) => {
  theme();
  return getComputedStyle(document.documentElement).getPropertyValue(`--${token}`).trim();
};

export function ColorsPage() {
  return (
    <For each={COLOR_GROUPS}>
      {(group) => (
        <Section title={group.title} note={group.note}>
          <div class="ds-swatches">
            <For each={group.tokens}>
              {([token, name]) => (
                <button type="button" class="ds-swatch" title={`Copy var(--${token})`} onClick={() => void copyText(`var(--${token})`, `var(--${token})`)}>
                  <i style={{ background: `var(--${token})` }} />
                  <b>{name}</b>
                  <span>--{token}</span>
                  <span>{tokenValue(token)}</span>
                </button>
              )}
            </For>
          </div>
        </Section>
      )}
    </For>
  );
}

export function TypographyPage() {
  return (
    <>
      <Section title="Families" note="Two variable fonts, both self-hosted.">
        <div class="ds-fonts">
          <div class="ds-card ds-font">
            <span class="ds-font-aa">Aa</span>
            <b>Inter Variable</b>
            <span class="muted">Everything you read: labels, buttons, paragraphs. Uses cv11 and ss01 for a single-storey a and open digits.</span>
            <code class="ds-font-var">var(--sans)</code>
          </div>
          <div class="ds-card ds-font">
            <span class="ds-font-aa mono">01</span>
            <b>Geist Mono Variable</b>
            <span class="muted">Numbers that change and must not jump: parameter values, code points, keys. Tabular figures.</span>
            <code class="ds-font-var">var(--mono)</code>
          </div>
        </div>
      </Section>
      <Section title="Scale" note="Few sizes, close together; hierarchy comes from weight and colour more than size.">
        <div class="ds-card ds-type">
          <For each={TYPE_SCALE}>
            {(t) => (
              <div class="ds-type-row">
                <span
                  class={"mono" in t && t.mono ? "mono" : ""}
                  style={{ "font-size": `${t.size}px`, "font-weight": t.weight, "letter-spacing": "tracking" in t ? t.tracking : undefined, color: "muted" in t && t.muted ? "var(--text-3)" : undefined }}
                >
                  {t.sample}
                </span>
                <span class="ds-type-meta">
                  <b>{t.name}</b>
                  <span>{t.size}px · {t.weight}{"mono" in t && t.mono ? " · mono" : ""}</span>
                  <span>{t.use}</span>
                </span>
              </div>
            )}
          </For>
        </div>
      </Section>
    </>
  );
}

export function ShapePage() {
  return (
    <>
      <Section title="Radius" note="Corners grow with the size of the thing: keys are tight, dialogs are soft.">
        <div class="ds-shapes">
          <For each={RADII}>
            {(r) => (
              <div class="ds-shape">
                <i style={{ "border-radius": r.px === 999 ? "999px" : `${r.px}px` }} />
                <b>{r.px === 999 ? "Pill" : `${r.px}px`}<Show when={"token" in r && r.token}><code>{"token" in r ? r.token : ""}</code></Show></b>
                <span>{r.use}</span>
              </div>
            )}
          </For>
        </div>
      </Section>
      <Section title="Shadows" note="Flat by default. Shadows only lift things that float over the page.">
        <div class="ds-shapes ds-shadows">
          <For each={SHADOWS}>
            {(s) => (
              <button type="button" class="ds-shape" title={`Copy var(--${s.token})`} onClick={() => void copyText(`var(--${s.token})`, `var(--${s.token})`)}>
                <i style={{ "box-shadow": `var(--${s.token})` }} />
                <b>{s.name}<code>--{s.token}</code></b>
                <span>{s.use}</span>
              </button>
            )}
          </For>
        </div>
      </Section>
      <Section title="Motion" note="Short and decelerating. Nothing moves when the system asks for reduced motion.">
        <div class="ds-card ds-type">
          <For each={MOTION}>
            {(m) => (
              <div class="ds-type-row">
                <span><b class="ds-motion-name">{m.name}</b> <span class="muted">{m.use}</span></span>
                <span class="ds-type-meta"><span class="mono">{m.value}</span><Show when={"token" in m}><span class="mono">{"token" in m ? m.token : ""}</span></Show></span>
              </div>
            )}
          </For>
        </div>
      </Section>
    </>
  );
}

export function IconsPage() {
  const [query, setQuery] = createSignal("");
  const shown = createMemo(() => ICON_NAMES.filter((n) => n.toLowerCase().includes(query().trim().toLowerCase())));
  return (
    <Section title={`${ICON_NAMES.length} icons`} note="24px grid, 1.75 stroke, round caps. Buttons draw them at 14px, menus at 14px, the inspector at 16px.">
      <Input type="search" placeholder="Filter icons" aria-label="Filter icons" value={query()} onInput={(e) => setQuery(e.currentTarget.value)} class="ds-icon-filter" />
      <div class="ds-icons">
        <For each={shown()} fallback={<p class="muted">No icon called “{query()}”.</p>}>
          {(name) => (
            <button type="button" class="ds-icon" title={`Copy <Icon name="${name}" />`} onClick={() => void copyText(`<Icon name="${name}" />`, `<Icon name="${name}" />`)}>
              <Icon name={name} />
              <span>{name}</span>
            </button>
          )}
        </For>
      </div>
    </Section>
  );
}
