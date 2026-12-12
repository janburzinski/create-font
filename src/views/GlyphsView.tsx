import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type { FontDoc, NodeRef, Vec } from "../types/font";
import type { EditorTool } from "../types/ui";
import { CHARSET, CHARSET_GROUPS } from "../constants/charset";
import { customGlyph, templateGlyph } from "../lib/font/doc";
import { TEMPLATES } from "../lib/glyphs/template";
import { toast } from "../lib/app/toasts";
import { compileGlyph, contoursToD, layoutText } from "../lib/glyphs/compile";
import { pairKern } from "../lib/glyphs/kerning";
import { contourToPath } from "../lib/glyphs/fit";
import { inversePoint } from "../lib/glyphs/geometry";
import { hasTemplate } from "../lib/glyphs/template";
import { clearGlyph, commit, editPaths, fitGlyphs, mutate, resetGlyph, setGlyph } from "../lib/data/store";
import { selectedChar, setSelectedChar, setTool, tool } from "../lib/app/ui-state";
import { fmtNum } from "../lib/app/format";
import { GlyphEditor } from "../components/editor/GlyphEditor";
import { GlyphSvg } from "../components/editor/GlyphSvg";
import { RulerSlider } from "../components/ui/RulerSlider";
import { Segmented } from "../components/ui/Segmented";
import { Icon } from "../components/ui/Icon";

export function GlyphsView(props: { doc: FontDoc }) {
  const [sel, setSel] = createSignal<NodeRef[]>([]);
  const [showInspector, setShowInspector] = createSignal(false);
  const [resize, setResize] = createSignal(false);
  const char = () => selectedChar();
  const glyph = () => props.doc.glyphs[char()];
  const compiled = createMemo(() => compileGlyph(props.doc, char()));
  // characters beyond the built-in set: added here, by an agent, or kept from an older version
  const others = createMemo(() => {
    const known = new Set(CHARSET);
    return Object.keys(props.doc.glyphs).filter((c) => !known.has(c) && c !== " ").sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);
  });
  /** Adds any character: typed, pasted, or as its code point (U+2192). */
  const addChar = (raw: string) => {
    const text = raw.trim();
    // a code point only with its prefix, so "cafe" or "1234" stay words
    const code = /^(?:u\+|0x)([0-9a-f]{1,6})$/i.exec(text);
    const n = code ? parseInt(code[1], 16) : -1;
    const chars = Array.from(text.normalize("NFC"));
    const c = code ? (n <= 0x10ffff ? String.fromCodePoint(n) : "") : chars.length === 1 ? chars[0] : "";
    if (!c || /^[\p{C}\p{Z}]$/u.test(c)) {
      toast("Type or paste one character, or its code like U+2192", "error");
      return false;
    }
    if (!props.doc.glyphs[c]) setGlyph(c, TEMPLATES[c] ? templateGlyph() : customGlyph([], "edit"));
    setSelectedChar(c);
    return true;
  };

  onMount(() => {
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
      const map: Record<string, EditorTool> = { v: "select", p: "pen", d: "draw", b: "draw", e: "erase" };
      if (map[e.key]) setTool(map[e.key]);
    };
    window.addEventListener("keydown", kd);
    onCleanup(() => window.removeEventListener("keydown", kd));
  });

  const selectedNodes = createMemo(() => {
    const paths = compiled()?.skeleton ?? [];
    const src = glyph()?.mode === "custom" ? glyph()!.paths : null;
    return sel()
      .map((s) => ({ s, node: (src ?? paths)[s.p]?.nodes[s.n] }))
      .filter((x) => x.node);
  });
  const selectedPaths = createMemo(() => [...new Set(sel().map((s) => s.p))]);

  const setNodeProp = (fn: (n: import("../types/font").PathNode) => import("../types/font").PathNode, transient = false) => {
    const set = new Set(sel().map((s) => s.p + ":" + s.n));
    editPaths(char(), (paths) => paths.map((p, pi) => ({ ...p, nodes: p.nodes.map((n, ni) => (set.has(pi + ":" + ni) ? fn(n) : n)) })), "edit", { transient });
  };

  const setPathProp = (fn: (p: import("../types/font").GlyphPath) => import("../types/font").GlyphPath) => {
    const set = new Set(selectedPaths());
    editPaths(char(), (paths) => paths.map((p, i) => (set.has(i) ? fn(p) : p)));
  };

  const expandToOutline = () => {
    const g = compiled();
    if (!g || !g.contours.length) return;
    const params = props.doc.params;
    const paths = g.contours
      .map((c) => c.map(([x, y]) => inversePoint(params, x, y) as Vec))
      .map((c) => contourToPath(c, 1.2))
      .filter((p): p is NonNullable<typeof p> => !!p);
    editPaths(char(), () => paths, "outline");
    setSel([]);
  };

  const setBearing = (key: "lsb" | "rsb", value: number, transient = false) => {
    // a wider advance than 32767 units wouldn't fit the font file
    const v = Math.max(-1000, Math.min(2000, value));
    mutate((d) => {
      const g = d.glyphs[char()];
      if (!g || g[key] === v) return d;
      return { ...d, glyphs: { ...d.glyphs, [char()]: { ...g, [key]: v } } };
    }, { transient });
  };

  const proof = createMemo(() => {
    const c = char();
    const ctx = /\p{Ll}/u.test(c) ? `n${c}n o${c}o ${c}${c}` : /\p{Lu}/u.test(c) ? `H${c}H O${c}O ${c}${c}` : /[0-9]/.test(c) ? `1${c}0 ${c}${c}` : `n${c}n H${c}H`;
    const { items, width } = layoutText(props.doc, ctx, pairKern);
    const m = props.doc.metrics;
    let d = "";
    let hd = "";
    for (const it of items) {
      if (!it.glyph) continue;
      const pd = contoursToD(it.glyph.contours, it.x + it.glyph.dx, 0);
      if (it.char === c) hd += pd;
      else d += pd;
    }
    return { d, hd, vb: `-40 ${-m.ascender - 30} ${width + 80} ${m.ascender - m.descender + 60}` };
  });

  const nodeW = () => selectedNodes()[0]?.node.w ?? 1;

  return (
    <div class="glyphs" classList={{ "show-inspector": showInspector() }}>
      <nav class="glyph-list" aria-label="Glyphs">
        <For each={CHARSET_GROUPS}>
          {(group) => (
            <section style={{ display: "grid", gap: "8px" }}>
              <div class="label">{group.label}</div>
              <div class="tile-grid">
                <For each={group.chars as readonly string[]}>
                  {(c) => {
                    const g = () => props.doc.glyphs[c];
                    return (
                      <button class="tile" classList={{ "empty-tile": !g() }} aria-current={char() === c} aria-label={`Glyph ${c}`} onClick={() => setSelectedChar(c)}>
                        <GlyphSvg doc={props.doc} char={c} lazy />
                        <span class="ch">{c}</span>
                        <Show when={g()?.mode === "custom"}>
                          <span class={`badge ${g()!.source}`} title={g()!.source === "hand" ? "Handwritten" : "Edited"} />
                        </Show>
                      </button>
                    );
                  }}
                </For>
              </div>
            </section>
          )}
        </For>
        <section style={{ display: "grid", gap: "8px" }}>
          <div class="label">Other</div>
          <div class="tile-grid">
            <For each={others()}>
              {(c) => (
                <button class="tile" aria-current={char() === c} aria-label={`Glyph ${c}`} onClick={() => setSelectedChar(c)}>
                  <GlyphSvg doc={props.doc} char={c} lazy />
                  <span class="ch">{c}</span>
                </button>
              )}
            </For>
            <form class="tile add-tile" onSubmit={(e) => { e.preventDefault(); const input = e.currentTarget.elements.namedItem("char") as HTMLInputElement; if (addChar(input.value)) input.value = ""; }}>
              <input name="char" class="add-input" aria-label="Add a character: type it, paste it, or enter its code like U+2192" placeholder="+" maxLength={8} autocomplete="off" spellcheck={false} />
            </form>
          </div>
          <p class="help" style={{ margin: 0 }}>Add any character: type or paste it, or its code like U+2192, then press Enter.</p>
        </section>
      </nav>

      <div class="editor-wrap">
        <div class="editor-toolbar">
          <Segmented<EditorTool>
            label="Tool"
            value={tool()}
            onChange={setTool}
            options={[
              { value: "select", label: <><Icon name="select" /> Select</>, title: "Select and move points (V)" },
              { value: "pen", label: <><Icon name="pen" /> Pen</>, title: "Click to place points, drag for curves (P)" },
              { value: "draw", label: <><Icon name="pencil" /> Draw</>, title: "Draw freehand strokes (D)" },
              { value: "erase", label: <><Icon name="eraser" /> Erase</>, title: "Remove whole strokes (E)" },
            ]}
          />
          <button class="btn btn-sm" aria-pressed={resize()} onClick={() => setResize(!resize())} title="Resize and move the whole letter (or hold ⌘)">
            <Icon name="fit" /> Resize
          </button>
          <div style={{ flex: 1 }} />
          <span class="help hide-sm">
            {tool() === "select" && "Click a stroke to move it · drag its blue dots to round corners (⇧ just one) · ⌘-drag moves the whole letter"}
            {tool() === "pen" && "Click to add points · drag for curves · click the first point to close · Enter to finish"}
            {tool() === "draw" && "Draw a stroke; it becomes editable points"}
            {tool() === "erase" && "Tap or drag across strokes to remove them"}
          </span>
          <button class="btn btn-sm btn-icon inspector-toggle" aria-pressed={showInspector()} title="Inspector" aria-label="Toggle inspector" onClick={() => setShowInspector(!showInspector())}>
            <Icon name="inspector" />
          </button>
        </div>
        <GlyphEditor doc={props.doc} char={char()} tool={tool()} mode="edit" selection={sel} setSelection={setSel} transformAll={resize()} />
        <div class="editor-proof">
          <svg viewBox={proof().vb} preserveAspectRatio="xMinYMid meet" aria-hidden="true">
            <path d={proof().d} style={{ opacity: 0.55 }} />
            <path d={proof().hd} />
          </svg>
        </div>
      </div>

      <aside class="inspector" aria-label="Inspector">
        <div class="insp-sec">
          <div style={{ display: "flex", "align-items": "flex-end", "justify-content": "space-between" }}>
            <div class="insp-big">{char()}</div>
            <div class="mono faint" style={{ "text-align": "right", "font-size": "11px" }}>
              U+{char().codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}
              <br />
              {glyph() ? (glyph()!.mode === "template" ? "template" : glyph()!.source === "hand" ? "handwritten" : glyph()!.source === "outline" ? "outline" : "edited") : "empty"}
            </div>
          </div>
          <div class="insp-row"><span>Advance</span><span class="mono">{compiled()?.advance ?? "–"}</span></div>
          <Show when={glyph()}>
            <div class="insp-row">
              <span>Left side</span>
              <input class="input num-input" type="number" value={glyph()!.lsb} min={-1000} max={2000} step={5} onChange={(e) => { setBearing("lsb", Number(e.currentTarget.value) || 0); e.currentTarget.value = String(glyph()!.lsb); }} aria-label="Left sidebearing adjustment" />
            </div>
            <div class="insp-row">
              <span>Right side</span>
              <input class="input num-input" type="number" value={glyph()!.rsb} min={-1000} max={2000} step={5} onChange={(e) => { setBearing("rsb", Number(e.currentTarget.value) || 0); e.currentTarget.value = String(glyph()!.rsb); }} aria-label="Right sidebearing adjustment" />
            </div>
          </Show>
          <div class="stack">
            <Show when={hasTemplate(char()) && glyph()?.mode !== "template"}>
              <button class="btn btn-sm" onClick={() => resetGlyph(char())}><Icon name="reset" /> Use template</button>
            </Show>
            <Show when={!glyph()}>
              <button class="btn btn-sm" onClick={() => editPaths(char(), (p) => p, "edit")}><Icon name="plus" /> Add glyph</button>
            </Show>
            <Show when={glyph()}>
              <Show when={glyph()?.mode === "custom"}>
                <button class="btn btn-sm" onClick={() => fitGlyphs([char()])} title="Scale this letter to the guide lines"><Icon name="fit" /> Fit to lines</button>
              </Show>
              <button class="btn btn-sm" onClick={() => clearGlyph(char())}><Icon name="trash" /> Clear</button>
              <button class="btn btn-sm" onClick={expandToOutline} disabled={!compiled()?.contours.length} title="Turn the strokes into outline points you can edit directly">
                <Icon name="outline" /> Expand to outline
              </button>
            </Show>
          </div>
        </div>

        <Show when={sel().length > 0}>
          <div class="insp-sec">
            <div class="label">{sel().length === 1 ? "Point" : `${sel().length} points`}</div>
            <Show when={selectedNodes().length === 1}>
              <div class="insp-row">
                <span>Position</span>
                <span class="mono">{fmtNum(selectedNodes()[0].node.x, 1)}, {fmtNum(selectedNodes()[0].node.y, 1)}</span>
              </div>
            </Show>
            <RulerSlider label="Pen width here" value={nodeW()} min={0} max={3} step={0.05} unit="×" def={1}
              onInput={(v) => setNodeProp((n) => ({ ...n, w: v }), true)} onCommit={commit} />
            <div class="stack">
              <button class="btn btn-sm" onClick={() => setNodeProp((n) => ({ ...n, corner: true }))}>Corner</button>
              <button class="btn btn-sm" onClick={() => setNodeProp((n) => ({ ...n, corner: false }))}>Smooth</button>
              <button class="btn btn-sm" onClick={() => setNodeProp((n) => ({ ...n, hi: undefined, ho: undefined, corner: true }))} title="Remove the curve handles">Straighten</button>
            </div>
            <div class="label" style={{ "margin-top": "4px" }}>Path</div>
            <div class="stack">
              <button class="btn btn-sm" onClick={() => setPathProp((p) => ({ ...p, kind: p.kind === "stroke" ? "fill" : "stroke" }))} title="A stroke is drawn with the pen; a fill is an outline">
                {props.doc.glyphs[char()]?.paths[selectedPaths()[0]]?.kind === "fill" ? "Make stroke" : "Make fill"}
              </button>
              <button class="btn btn-sm" onClick={() => setPathProp((p) => ({ ...p, closed: !p.closed && p.nodes.length >= 3 }))}>Open / close</button>
              <button class="btn btn-sm btn-danger" onClick={() => {
                const set = new Set(selectedPaths());
                editPaths(char(), (paths) => paths.filter((_, i) => !set.has(i)));
                setSel([]);
              }}>Delete path</button>
            </div>
          </div>
        </Show>

        <div class="help">
          <p><span class="kbd">V</span> select · <span class="kbd">P</span> pen · <span class="kbd">D</span> draw · <span class="kbd">E</span> erase</p>
          <p>Click any stroke (a bar, a bowl, a dot) to grab all of it; shift-click adds more. A selected stroke shows blue dots: drag one inside a corner to round every corner of the letter, or one on a curve to make the curves rounder or squarer (on a template letter that is the font-wide Roundness). Hold <span class="kbd">⇧</span> as you start dragging to change just that one corner or curve. Hold <span class="kbd">⌘</span> and drag to resize or move the whole letter; it snaps to the guide lines and the rest of the letter. Corners keep proportions (shift frees them), <span class="kbd">⌥</span> resizes from the centre.</p>
          <p>A dragged point, and the Pen's next point, snaps onto other points and onto other strokes (where they cross a guide line, if one is near); hold <span class="kbd">⌥</span> to place it freely. Hold <span class="kbd">⇧</span> to keep a drag, a handle or the Pen's next point at 0°, 45° or 90°.</p>
          <p>Arrows nudge (shift for 10) · <span class="kbd">⌫</span> deletes points · space-drag or two fingers pan · pinch or ⌘-scroll zooms.</p>
          <p>Strokes follow the pen settings in Design. “Expand to outline” turns them into fixed outlines you can edit point by point.</p>
        </div>
      </aside>
    </div>
  );
}
