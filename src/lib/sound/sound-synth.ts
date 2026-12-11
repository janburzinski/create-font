import type { SoundName } from "../../types/sound";

/** The synthesised sounds the app used before recordings, kept for comparison in the Sound lab. */
export function playSynth(name: SoundName, c: AudioContext, out: AudioNode) {
  const master = c.createGain();
  master.gain.value = 0.7;
  master.connect(out);

  const tone = (freq: number, dur: number, gain: number, opts: { type?: OscillatorType; at?: number; to?: number } = {}) => {
    const t = c.currentTime + (opts.at ?? 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = opts.type ?? "sine";
    o.frequency.setValueAtTime(freq, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.03);
  };

  const noise = (dur: number, gain: number, freq: number, q = 1.2) => {
    const t = c.currentTime;
    const buf = c.createBuffer(1, Math.floor(c.sampleRate * 0.08), c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  };

  switch (name) {
    case "press":
      noise(0.018, 0.09, 3200);
      tone(1100, 0.022, 0.012);
      break;
    case "tab":
      tone(720, 0.045, 0.028, { type: "triangle", to: 560 });
      break;
    case "tick":
      tone(2600, 0.012, 0.012);
      break;
    case "snap":
      tone(1320, 0.03, 0.022, { type: "triangle" });
      tone(1980, 0.045, 0.02, { type: "triangle", at: 0.028 });
      break;
    case "toggleOn":
      tone(660, 0.05, 0.026, { type: "triangle" });
      tone(990, 0.06, 0.024, { type: "triangle", at: 0.045 });
      break;
    case "toggleOff":
      tone(990, 0.05, 0.024, { type: "triangle" });
      tone(660, 0.06, 0.022, { type: "triangle", at: 0.045 });
      break;
    case "success":
      tone(1046.5, 0.14, 0.03, { type: "triangle" });
      tone(1318.5, 0.22, 0.028, { type: "triangle", at: 0.08 });
      break;
    case "error":
      tone(240, 0.2, 0.04, { type: "triangle", to: 170 });
      break;
    case "stroke":
      noise(0.03, 0.035, 1800, 0.8);
      break;
    case "undo":
      tone(540, 0.05, 0.024, { type: "triangle", to: 430 });
      break;
  }
}