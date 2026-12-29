// Sons des cadeaux : enregistrements d'orchestre mixés d'avance, lus par le processus principal (CSP : aucun média ni réseau ici).
import type { Gift } from "../../shared/api";
import { giftSounds, type GiftMoment, type GiftSoundName } from "./giftScore";

type What = Pick<Gift, "kind" | "detail" | "amount">;
const VOLUME = 0.75;
const ready = new Map<GiftSoundName, Promise<AudioBuffer | null>>();
let live: AudioContext | null = null;

function load(name: GiftSoundName): Promise<AudioBuffer | null> {
  let p = ready.get(name);
  if (!p) {
    p = window.wecraft.account.giftSound(name).then(
      (b) => (b ? new OfflineAudioContext(2, 1, 48000).decodeAudioData(b.slice().buffer) : null),
    ).catch(() => null);
    ready.set(name, p);
  }
  return p;
}
/** Prépare les sons d'un cadeau pour qu'ils partent à l'instant du clic. */
export function preloadGiftSounds(g: What): void {
  for (const m of ["arrive", "open", "equip"] as const) for (const s of giftSounds(m, g)) void load(s.name);
}
/** Coupe ce qui joue. */
export function stopGiftSound(): void {
  const c = live;
  live = null;
  void c?.close().catch(() => undefined);
}
/** Joue un moment. Sans sortie audio ou sans fichier, le cadeau s'ouvre en silence. */
export async function playGiftSound(moment: GiftMoment, g: What): Promise<void> {
  stopGiftSound();
  try {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    live = ctx;
    const out = ctx.createGain();
    out.gain.value = VOLUME;
    out.connect(ctx.destination);
    const t0 = ctx.currentTime + 0.02;
    let left = 0;
    for (const { name, at } of giftSounds(moment, g)) {
      const buf = await load(name);
      if (live !== ctx) return;
      if (!buf) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(out);
      const late = Math.max(0, ctx.currentTime - (t0 + at)); // chargé en retard : on reprend au bon endroit
      if (late < buf.duration) {
        left++;
        src.onended = () => --left <= 0 && live === ctx && stopGiftSound();
        src.start(Math.max(ctx.currentTime, t0 + at), late);
      }
    }
    if (!left && live === ctx) stopGiftSound();
  } catch {
    // aucun périphérique audio
  }
}
