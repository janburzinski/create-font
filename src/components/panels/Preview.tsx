import { For, Show, createEffect, createSignal, on, onCleanup, onMount, type JSX } from "solid-js";
import type { FontDoc } from "../../types/font";
import { liveFamily } from "../../lib/data/store";
import { canDock, dockWidth, setDockWidth, setPreviewDocked, setPreviewOpen } from "../../lib/app/ui-state";
import { RulerSlider } from "../ui/RulerSlider";
import { capture } from "../../lib/app/pointer";
import { theme as appTheme } from "../../lib/app/theme";
import { frameUpdate } from "../../lib/app/frame";
import { Segmented } from "../ui/Segmented";
import { Icon } from "../ui/Icon";
import { TextImageButton } from "../export/TextImageButton";

type Sample = "words" | "alphabet" | "paragraph";
type Theme = "dark" | "paper" | "blue";
const THEME_KEY = "create:preview-bg";

const SAMPLES: Record<Sample, { size: number; text: (d: FontDoc) => string }> = {
  words: { size: 132, text: (d) => `${d.sample || "Handgloves"}\nHamburgefonstiv` },
  alphabet: { size: 76, text: () => "ABCDEFGHIJKLM\nNOPQRSTUVWXYZ\nabcdefghijklm\nnopqrstuvwxyz\n0123456789 äöüß\néçñøåłšő «»“”…" },
  paragraph: {
    size: 30,
    text: () =>
      "The quick brown fox jumps over the lazy dog. Sphinx of black quartz, judge my vow! Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich. Pack my box with five dozen liquor jugs (and 1234567890 more).",
  },
};

/** The font as finished type: no guides, no points, just text in it. */
export function Preview(props: { doc: FontDoc; docked?: boolean }) {
  let dialog!: HTMLDialogElement;
  let root!: HTMLElement;
  let area!: HTMLTextAreaElement;
  const [sample, setSample] = createSignal<Sample>("words");
  const [text, setText] = createSignal(SAMPLES.words.text(props.doc));
  const [size, setSize] = createSignal(SAMPLES.words.size);
  // the last background picked, otherwise whichever matches the app
  const saved = localStorage.getItem(THEME_KEY);
  const [theme, setThemeSignal] = createSignal<Theme>(
    saved === "dark" || saved === "paper" || saved === "blue" ? saved : appTheme() === "light" ? "paper" : "dark",
  );
  const setTheme = (t: Theme) => {
    setThemeSignal(t);
    localStorage.setItem(THEME_KEY, t);
  };
  const family = () => (liveFamily() ? `"${liveFamily()}", var(--sans)` : "var(--sans)");

  // big samples shrink to fit the longest line, until the size is set by hand
  let manual = false;
  let measure: { text: string; family: string; width: number } | undefined;
  const fitSize = () => {
    const preset = SAMPLES[sample()].size;
    if (sample() === "paragraph") return setSize(preset);
    const value = text(), font = family();
    if (measure?.text !== value || measure.family !== font) {
      const probe = document.createElement("span");
      probe.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;width:max-content;font-size:100px;font-family:${font}`;
      probe.textContent = value.replace(/^$/gm, " ");
      document.body.appendChild(probe);
      measure = { text: value, family: font, width: Math.max(1, probe.getBoundingClientRect().width) };
      probe.remove();
    }
    setSize(Math.max(12, Math.min(preset, Math.floor(((area.clientWidth || 600) / measure.width) * 100 * 0.97))));
  };

  const grow = () => {
    area.style.height = "auto";
    area.style.height = area.scrollHeight + 2 + "px";
  };
  let refit = false;
  const updates = frameUpdate<void>(() => {
    if (refit && !manual) fitSize();
    refit = false;
    grow();
  });
  const scheduleFit = () => {
    refit = true;
    updates.schedule();
  };
  const pick = (s: Sample) => {
    manual = false;
    setSample(s);
    setText(SAMPLES[s].text(props.doc));
    setSize(SAMPLES[s].size);
    scheduleFit();
  };

  createEffect(() => {
    liveFamily();
    scheduleFit();
  });
  // The box is as tall as its text: measure again once a new size, line height or font is on screen,
  // so a measurement taken a frame too early (the "g" clipped at the bottom) corrects itself.
  createEffect(on([size, family], () => updates.schedule(), { defer: true }));
  onMount(() => {
    if (!props.docked) {
      dialog.showModal();
      dialog.focus();
    }
    let disposed = false;
    void document.fonts.ready.then(() => {
      if (disposed) return;
      measure = undefined;
      scheduleFit();
    });
    let previousWidths = "";
    const ro = new ResizeObserver(() => {
      const widths = `${root.clientWidth}:${area.clientWidth}`;
      if (widths === previousWidths) return;
      previousWidths = widths;
      scheduleFit();
    });
    ro.observe(root);
    ro.observe(area);
    // any font finishing later (the live font, Inter for the fallback) changes how tall the lines are
    const loaded = () => scheduleFit();
    document.fonts.addEventListener("loadingdone", loaded);
    onCleanup(() => {
      disposed = true;
      ro.disconnect();
      document.fonts.removeEventListener("loadingdone", loaded);
    });
  });

  const [resize, setResize] = createSignal<{ id: number; right: number } | null>(null);
  const endResize = (e: PointerEvent) => {
    if (resize()?.id === e.pointerId) setResize(null);
  };

  const content = (): JSX.Element => (
    <>
      <header class="preview-bar">
        <div class="preview-title">
          <span class="card-title">Preview</span>
          <span class="card-sub">{props.doc.name}</span>
        </div>
        <Segmented<Sample>
          label="Sample"
          value={sample()}
          onChange={pick}
          options={[
            { value: "words", label: "Words" },
            { value: "alphabet", label: "Alphabet" },
            { value: "paragraph", label: "Paragraph" },
          ]}
        />
        <div class="preview-size">
          <RulerSlider label="Size" value={size()} min={12} max={260} step={1} unit="px" onInput={(v) => { manual = true; setSize(v); updates.schedule(); }} />
        </div>
        <Segmented<Theme>
          label="Background"
          value={theme()}
          onChange={setTheme}
          options={[
            { value: "dark", label: "Dark" },
            { value: "paper", label: "Paper" },
            { value: "blue", label: "Blue" },
          ]}
        />
        <div class="preview-actions">
          <Show
            when={props.docked}
            fallback={
              <Show when={canDock()}>
                <button class="btn btn-ghost btn-icon btn-sm" aria-label="Open on the right" title="Open on the right" onClick={() => { setPreviewDocked(true); dialog.close(); }}>
                  <Icon name="panelRight" />
                </button>
              </Show>
            }
          >
            <button class="btn btn-ghost btn-icon btn-sm" aria-label="Open full screen" title="Open full screen" onClick={() => setPreviewOpen(true)}>
              <Icon name="maximize" />
            </button>
          </Show>
          <TextImageButton
            doc={props.doc}
            class="btn btn-ghost btn-sm"
            iconOnly
            text={text}
            layout={() => ({ size: size(), leading: size() > 60 ? 1.12 : 1.45, maxWidth: area.clientWidth })}
            choices={() => {
              const style = getComputedStyle(root);
              const ink = style.getPropertyValue("--pv-ink").trim() || "#141414";
              const background = style.getPropertyValue("--pv-bg").trim() || "#f4f3ee";
              return [
                { label: "Vector, on this background", format: "svg", ink, background },
                { label: "On this background", format: "png", ink, background },
                { label: "Transparent background", format: "png", ink: "#111111" },
              ];
            }}
          />
          <button
            class="btn btn-icon btn-sm"
            aria-label="Close preview"
            title={props.docked ? "Close side panel" : "Close (Esc)"}
            onClick={() => (props.docked ? setPreviewDocked(false) : dialog.close())}
          >
            <Icon name="x" />
          </button>
        </div>
      </header>
      <div class="preview-body">
        <textarea
          ref={area}
          class="preview-text"
          aria-label="Preview text, editable"
          spellcheck={false}
          value={text()}
          onInput={(e) => {
            setText(e.currentTarget.value);
            updates.schedule();
          }}
          style={{
            "font-family": family(),
            "font-size": `${size()}px`,
            "line-height": size() > 60 ? "1.12" : "1.45",
          }}
        />
        <div class="preview-strip" style={{ "font-family": family() }}>
          <For each={[14, 18, 24]}>
            {(s) => <p style={{ "font-size": `${s}px` }}>{SAMPLES.paragraph.text(props.doc)}</p>}
          </For>
        </div>
      </div>
    </>
  );

  return (
    <Show
      when={props.docked}
      fallback={
        <dialog
          ref={(el) => (dialog = root = el)}
          class="preview-sheet"
          data-theme={theme()}
          tabIndex={-1}
          aria-label={`Preview of ${props.doc.name}`}
          onClose={() => setPreviewOpen(false)}
        >
          {content()}
        </dialog>
      }
    >
      <aside
        ref={(el) => (root = el)}
        class="preview-sheet preview-dock"
        classList={{ resizing: !!resize() }}
        data-theme={theme()}
        aria-label={`Preview of ${props.doc.name}`}
        style={{ width: `${dockWidth()}px` }}
      >
        <div
          class="dock-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize preview"
          aria-valuenow={dockWidth()}
          tabIndex={0}
          onPointerDown={(e) => {
            e.preventDefault();
            capture(e.currentTarget, e.pointerId);
            setResize({ id: e.pointerId, right: root.getBoundingClientRect().right });
          }}
          onPointerMove={(e) => {
            const active = resize();
            if (active?.id === e.pointerId) setDockWidth(active.right - e.clientX);
          }}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 64 : 16;
            if (e.key === "ArrowLeft") (e.preventDefault(), setDockWidth(dockWidth() + step));
            else if (e.key === "ArrowRight") (e.preventDefault(), setDockWidth(dockWidth() - step));
          }}
        />
        {content()}
      </aside>
    </Show>
  );
}
