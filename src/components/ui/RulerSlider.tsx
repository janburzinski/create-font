import { For, createMemo } from "solid-js";
import { capture } from "../../lib/pointer";
import { fmtNum } from "../../lib/format";
import { play } from "../../lib/sound";

export interface RulerProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  def?: number;
  hint?: string;
  onInput: (v: number) => void;
  onCommit?: () => void;
}

const TICKS = 20;

export function RulerSlider(props: RulerProps) {
  let track!: HTMLDivElement;
  let input!: HTMLInputElement;
  const frac = () => (props.value - props.min) / (props.max - props.min);
  const defFrac = createMemo(() => (props.def == null ? null : (props.def - props.min) / (props.max - props.min)));

  // a soft tick each time the value crosses one of the ruler's marks
  let lastTick = -1;
  const emit = (v: number) => {
    const t = Math.floor(((v - props.min) / (props.max - props.min)) * TICKS + 1e-6);
    if (lastTick !== -1 && t !== lastTick) play("tick");
    lastTick = t;
    props.onInput(v);
  };

  const snap = (v: number) => {
    const s = Math.round((v - props.min) / props.step) * props.step + props.min;
    const clamped = Math.max(props.min, Math.min(props.max, s));
    return Number(clamped.toFixed(4));
  };

  const fromPointer = (clientX: number) => {
    const r = track.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (clientX - r.left - 10) / (r.width - 20)));
    return snap(props.min + f * (props.max - props.min));
  };

  let dragging = false;
  let startX = 0;
  let startVal = 0;
  let fine = false;
  // a finger only drags once it moves sideways; up and down scrolls the panel
  let touch: { id: number; x: number; y: number } | null = null;

  const start = (e: PointerEvent) => {
    input.focus({ preventScroll: true });
    capture(track, e.pointerId);
    dragging = true;
    lastTick = Math.floor(frac() * TICKS + 1e-6);
    fine = e.shiftKey;
    startX = e.clientX;
    startVal = props.value;
    if (!fine) {
      const v = fromPointer(e.clientX);
      if (v !== props.value) emit(v);
    }
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    if (e.pointerType === "touch") {
      touch = { id: e.pointerId, x: e.clientX, y: e.clientY };
      return;
    }
    e.preventDefault();
    start(e);
  };
  const onMove = (e: PointerEvent) => {
    if (touch?.id === e.pointerId) {
      const dx = Math.abs(e.clientX - touch.x), dy = Math.abs(e.clientY - touch.y);
      if (dx > 6 && dx > dy) {
        touch = null;
        start(e);
      } else if (dy > 6) touch = null;
      return;
    }
    if (!dragging) return;
    let v: number;
    if (fine) {
      const r = track.getBoundingClientRect();
      v = snap(startVal + ((e.clientX - startX) / (r.width - 20)) * (props.max - props.min) * 0.15);
    } else v = fromPointer(e.clientX);
    if (v !== props.value) emit(v);
  };
  const onUp = (e: PointerEvent) => {
    // a tap sets the value like a click
    if (touch?.id === e.pointerId) {
      touch = null;
      start(e);
    }
    if (!dragging) return;
    dragging = false;
    props.onCommit?.();
  };
  const onCancel = (e: PointerEvent) => {
    if (touch?.id === e.pointerId) touch = null;
    else if (dragging) onUp(e);
  };

  return (
    <div class="ruler" title={props.hint}>
      <div class="ruler-head">
        <span class="name">{props.label}</span>
        <span class="val">
          {fmtNum(props.value, props.step)}
          {props.unit ?? ""}
        </span>
      </div>
      <div
        ref={track}
        class="ruler-track"
        style={{ "--v": String(frac()) }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onDblClick={() => {
          if (props.def != null) {
            props.onInput(props.def);
            props.onCommit?.();
          }
        }}
      >
        <div class="ruler-fill" />
        <div class="ruler-ticks">
          <For each={Array.from({ length: TICKS + 1 }, (_, i) => i)}>
            {(i) => <i class={i % 5 === 0 ? "major" : ""} style={{ left: `${(i / TICKS) * 100}%` }} />}
          </For>
          {defFrac() != null && <i class="def" style={{ left: `${defFrac()! * 100}%` }} />}
        </div>
        <div class="ruler-bar" />
        <input
          ref={input}
          type="range"
          aria-label={props.label}
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          onInput={(e) => props.onInput(Number(e.currentTarget.value))}
          onChange={() => props.onCommit?.()}
        />
      </div>
    </div>
  );
}
