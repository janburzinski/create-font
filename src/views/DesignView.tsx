import { For, Show } from "solid-js";
import type { Cap, FontDoc, Join, Params } from "../types/font";
import { DEFAULT_METRICS, DEFAULT_PARAMS, METRIC_SPECS, PRESETS, SHAPE_SPECS, SPACING_SPECS, STROKE_SPECS, type ParamSpec } from "../constants/defaults";
import { commit, fitGlyphs, setMetric, setParam, setParams } from "../lib/store";
import { Stage } from "../components/Stage";
import { RulerSlider } from "../components/ui/RulerSlider";
import { Segmented } from "../components/ui/Segmented";
import { Icon } from "../components/ui/Icon";

export function DesignView(props: { doc: FontDoc; fontId: string }) {
  const slider = (spec: ParamSpec) => (
    <RulerSlider
      label={spec.label}
      value={props.doc.params[spec.key] as number}
      min={spec.min}
      max={spec.max}
      step={spec.step}
      unit={spec.unit}
      hint={spec.hint}
      def={DEFAULT_PARAMS[spec.key] as number}
      onInput={(v) => setParam(spec.key, v as never, { transient: true })}
      onCommit={commit}
    />
  );
  const activePreset = () =>
    PRESETS.find((p) => Object.entries(p.params).every(([k, v]) => props.doc.params[k as keyof Params] === v))?.name;

  const shuffle = () => {
    const r = (a: number, b: number, step = 1) => Math.round((a + Math.random() * (b - a)) / step) * step;
    setParams({
      weight: r(20, 170),
      contrast: Math.random() < 0.5 ? 0 : r(0.2, 0.95, 0.01),
      penAngle: r(-10, 60),
      width: r(0.75, 1.35, 0.01),
      slant: Math.random() < 0.6 ? 0 : r(4, 14, 0.5),
      roundness: r(0.3, 0.9, 0.01),
      wobble: Math.random() < 0.7 ? 0 : r(4, 18, 0.5),
      cap: (["round", "flat", "square"] as Cap[])[Math.floor(Math.random() * 3)],
      join: (["round", "miter", "bevel"] as Join[])[Math.floor(Math.random() * 3)],
    });
  };

  return (
    <div class="design">
      <Stage doc={props.doc} fontId={props.fontId} />
      <div class="controls">
        <div class="controls-top">
          <div class="ctl-group">
          <span class="label">Preset</span>
          <div class="presets">
            <For each={PRESETS}>
              {(p) => (
                <button class="btn btn-sm" aria-pressed={activePreset() === p.name} onClick={() => setParams(p.params)}>
                  {p.name}
                </button>
              )}
            </For>
            <button class="btn btn-sm btn-ghost" onClick={shuffle} title="Random parameters">
              <Icon name="sparkle" /> Surprise me
            </button>
          </div>
          </div>
          <div style={{ flex: 1 }} />
          <div class="ctl-group">
          <span class="label">Ends</span>
          <Segmented<Cap>
            label="Stroke ends"
            value={props.doc.params.cap}
            onChange={(v) => setParam("cap", v)}
            options={[{ value: "round", label: "Round" }, { value: "flat", label: "Flat" }, { value: "square", label: "Square" }]}
          />
          </div>
          <div class="ctl-group">
          <span class="label">Corners</span>
          <Segmented<Join>
            label="Corners"
            value={props.doc.params.join}
            onChange={(v) => setParam("join", v)}
            options={[{ value: "round", label: "Round" }, { value: "miter", label: "Sharp" }, { value: "bevel", label: "Bevel" }]}
          />
          </div>
        </div>
        <div class="control-cards">
          <section class="control-card">
            <header><span class="card-title">Pen</span><span class="card-sub">How every stroke is drawn</span></header>
            <For each={STROKE_SPECS}>{slider}</For>
          </section>
          <section class="control-card">
            <header><span class="card-title">Shape</span><span class="card-sub">Proportions of the letters</span></header>
            <For each={SHAPE_SPECS}>{slider}</For>
          </section>
          <section class="control-card">
            <header><span class="card-title">Metrics</span><span class="card-sub">Where letters sit and reach</span></header>
            <For each={METRIC_SPECS}>
              {(m) => (
                <RulerSlider
                  label={m.label}
                  value={props.doc.metrics[m.key]}
                  min={m.min}
                  max={m.max}
                  step={1}
                  def={DEFAULT_METRICS[m.key]}
                  onInput={(v) => setMetric(m.key, v, { transient: true })}
                  onCommit={commit}
                />
              )}
            </For>
            <Show when={Object.values(props.doc.glyphs).some((g) => g.mode === "custom" && g.source === "hand")}>
              <button class="btn btn-sm" style={{ "justify-self": "start" }} onClick={() => fitGlyphs("hand")} title="Scale handwritten letters to these lines">
                <Icon name="fit" /> Fit handwriting to these lines
              </button>
            </Show>
          </section>
          <section class="control-card">
            <header><span class="card-title">Spacing</span><span class="card-sub">Room around and between letters</span></header>
            <For each={SPACING_SPECS}>{slider}</For>
          </section>
        </div>
      </div>
    </div>
  );
}
