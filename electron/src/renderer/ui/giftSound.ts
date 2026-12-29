// Sons des cadeaux, fabriqués par Web Audio : aucun fichier, donc rien à télécharger, aucune licence, CSP inchangée.
import type { Gift } from "../../shared/api";
import { giftScore, type GiftMoment, type Sound } from "./giftScore";

/** Durée de l'écho, en secondes. */
const ECHO = 1.8;
/** Grande salle : un souffle qui s'éteint, différent à gauche et à droite. */
function echo(ctx: BaseAudioContext): AudioBuffer {
  const n = Math.ceil(ctx.sampleRate * ECHO);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  }
  return b;
}

/** Programme une partition sur un contexte audio (réel, ou hors ligne pour les essais). Renvoie l'instant de fin. */
export function schedule(ctx: BaseAudioContext, score: readonly Sound[], volume: number): number {
  const t0 = ctx.currentTime + 0.03;
  const out = ctx.createGain();
  out.gain.value = volume;
  const limit = ctx.createDynamicsCompressor(); // plusieurs notes ensemble : jamais de saturation
  limit.threshold.value = -10;
  limit.ratio.value = 12;
  out.connect(limit).connect(ctx.destination);
  const hall = ctx.createConvolver();
  hall.buffer = echo(ctx);
  hall.connect(out);
  let end = t0;
  for (const s of score) {
    const a = t0 + s.at;
    const b = a + s.dur;
    end = Math.max(end, b);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, a);
    env.gain.exponentialRampToValueAtTime(s.vol, a + (s.rise !== undefined ? Math.max(0.004, s.dur * s.rise) : s.wave === "noise" ? s.dur * 0.4 : 0.008));
    env.gain.exponentialRampToValueAtTime(0.0001, b);
    env.connect(out);
    if (s.wet) {
      const send = ctx.createGain();
      send.gain.value = s.wet;
      env.connect(send).connect(hall);
    }
    let src: AudioScheduledSourceNode;
    if (s.wave === "noise") {
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * s.dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const n = ctx.createBufferSource();
      n.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 1.2;
      f.frequency.setValueAtTime(s.from, a);
      f.frequency.exponentialRampToValueAtTime(s.to, b);
      n.connect(f).connect(env);
      src = n;
    } else {
      const o = ctx.createOscillator();
      o.type = s.wave;
      o.frequency.setValueAtTime(s.from, a);
      if (s.to !== s.from) o.frequency.exponentialRampToValueAtTime(s.to, b);
      o.connect(env);
      src = o;
    }
    src.start(a);
    src.stop(b);
  }
  return end + ECHO;
}

const VOLUME = 0.5;
let live: AudioContext | null = null;
/** Coupe tout de suite ce qui joue. */
export function stopGiftSound(): void {
  const c = live;
  live = null;
  void c?.close().catch(() => undefined);
}
/** Joue un son. Sans sortie audio, le cadeau s'ouvre en silence. */
export function playGiftSound(moment: GiftMoment, g: Pick<Gift, "kind" | "detail" | "amount">): void {
  stopGiftSound();
  try {
    const ctx = new AudioContext();
    live = ctx;
    const end = schedule(ctx, giftScore(moment, g), VOLUME);
    window.setTimeout(() => live === ctx && stopGiftSound(), (end - ctx.currentTime) * 1000 + 400);
  } catch {
    // aucun périphérique audio
  }
}
