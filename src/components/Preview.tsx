import { For, createSignal, onCleanup, onMount } from "solid-js";
import type { FontDoc } from "../types/font";
import { liveFamily } from "../lib/store";
import { setPreviewOpen } from "../lib/ui-state";
import { RulerSlider } from "./ui/RulerSlider";
import { Segmented } from "./ui/Segmented";
import { Icon } from "./ui/Icon";

type Sample = "words" | "alphabet" | "paragraph";
type Theme = "dark" | "paper";

const SAMPLES: Record<Sample, { size: number; text: (d: FontDoc) => string }> = {
  words: { size: 132, text: (d) => `${d.sample || "Handgloves"}\nHamburgefonstiv` },
  alphabet: { size: 76, text: () => "ABCDEFGHIJKLM\nNOPQRSTUVWXYZ\nabcdefghijklm\nnopqrstuvwxyz\n0123456789 äöüß" },
  paragraph: {
    size: 30,
    text: () =>
      "The quick brown fox jumps over the lazy dog. Sphinx of black quartz, judge my vow! Zwölf Boxkämpfer jagen Viktor quer über den großen Sylter Deich. Pack my box with five dozen liquor jugs (and 1234567890 more).",
  },
};

/** The font as finished type: no guides, no points, just text in it. */
export function Preview(props: { doc: FontDoc }) {
  let dialog!: HTMLDialogElement;
  let area!: HTMLTextAreaElement;
  const [sample, setSample] = createSignal<Sample>("words");
  const [text, setText] = createSignal(SAMPLES.words.text(props.doc));
  const [size, setSize] = createSignal(SAMPLES.words.size);
  const [theme, setTheme] = createSignal<Theme>("dark");
  const family = () => (liveFamily() ? `"${liveFamily()}", var(--sans)` : "var(--sans)");

  // big samples shrink to fit the longest line, until the size is set by hand
  let manual = false;
  const fitSize = () => {
    if (manual || !area) return;
    const preset = SAMPLES[sample()].size;
    if (sample() === "paragraph") return setSize(preset);
    const probe = document.createElement("span");
    probe.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;font-size:100px;font-family:${family()}`;
    document.body.appendChild(probe);
    let widest = 1;
    for (const line of text().split("\n")) {
      probe.textContent = line || " ";
      widest = Math.max(widest, probe.getBoundingClientRect().width);
    }
    probe.remove();
    setSize(Math.max(12, Math.min(preset, Math.floor(((area.clientWidth || 600) / widest) * 100 * 0.97))));
    requestAnimationFrame(grow);
  };

  const grow = () => {
    area.style.height = "auto";
    area.style.height = area.scrollHeight + 2 + "px";
  };
  const pick = (s: Sample) => {
    setSample(s);
    setText(SAMPLES[s].text(props.doc));
    setSize(SAMPLES[s].size);
    manual = false;
    requestAnimationFrame(fitSize);
  };

  onMount(() => {
    dialog.showModal();
    dialog.focus();
    requestAnimationFrame(fitSize);
    // the live font may still be loading on a fresh page
    void document.fonts.ready.then(() => requestAnimationFrame(fitSize));
    const ro = new ResizeObserver(() => requestAnimationFrame(() => (manual ? grow() : fitSize())));
    ro.observe(dialog);
    onCleanup(() => ro.disconnect());
  });

  return (
    <dialog
      ref={dialog}
      class="preview-sheet"
      data-theme={theme()}
      tabIndex={-1}
      aria-label={`Preview of ${props.doc.name}`}
      onClose={() => setPreviewOpen(false)}
    >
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
          <RulerSlider label="Size" value={size()} min={12} max={260} step={1} unit="px" onInput={(v) => { manual = true; setSize(v); requestAnimationFrame(grow); }} />
        </div>
        <Segmented<Theme>
          label="Background"
          value={theme()}
          onChange={setTheme}
          options={[
            { value: "dark", label: "Dark" },
            { value: "paper", label: "Paper" },
          ]}
        />
        <button class="btn btn-icon btn-sm" aria-label="Close preview" title="Close (Esc)" onClick={() => dialog.close()}>
          <Icon name="x" />
        </button>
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
            grow();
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
    </dialog>
  );
}
