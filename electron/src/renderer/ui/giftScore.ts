// Partitions des sons de cadeaux : données pures, testées sans navigateur (lecture dans giftSound.ts). Les temps suivent les animations de wecraft.css.
import type { Gift } from "../../shared/api";

export interface Sound {
  /** Début et durée, en secondes. */
  at: number;
  dur: number;
  /** « noise » : souffle filtré (ruban, carte) ; sinon forme d'onde d'une note. */
  wave: "square" | "triangle" | "sine" | "noise";
  /** Fréquence de départ et d'arrivée (Hz) ; pour un souffle, celle du filtre. */
  from: number;
  to: number;
  /** 0 à 1. */
  vol: number;
}
export type GiftMoment = "arrive" | "open" | "reveal" | "equip";

/** Moment où la carte commence à montrer sa face, pendant l'ouverture. */
export const REVEAL_AT = 1.1;

const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
const note = (at: number, n: number, dur: number, vol: number, wave: Sound["wave"] = "square"): Sound => ({ at, dur, wave, from: midi(n), to: midi(n), vol });
/** Note de console rétro : un carré net, doublé d'un triangle plus rond. */
const chip = (at: number, n: number, dur: number, vol: number): Sound[] => [note(at, n, dur, vol * 0.45), note(at, n, dur * 1.2, vol, "triangle")];

/** Petit air de la révélation : il change avec le cadeau. */
function tune(g: Pick<Gift, "kind" | "detail" | "amount">): Sound[] {
  if (g.kind === "eclats") {
    // pluie de cristaux, plus longue quand la somme est grosse
    const n = g.amount >= 1000 ? 10 : g.amount >= 250 ? 7 : 5;
    const scale = [83, 88, 90, 95, 100];
    return [...Array.from({ length: n }, (_, i) => note(i * 0.07, scale[i % 5]! - (i >= 5 ? 5 : 0), 0.3, 0.22, "sine")), ...chip(n * 0.07, 83, 0.09, 0.3), ...chip(n * 0.07 + 0.09, 88, 0.55, 0.3)];
  }
  const big = g.kind === "skin" || g.detail === "vip";
  // arpège de do majeur puis accord tenu ; skins et VIP : une réponse de plus avant l'accord
  const run = big ? [72, 76, 79, 84, 81, 84, 88] : [72, 76, 79, 84];
  const end = run.length * 0.085;
  return [...run.flatMap((n, i) => chip(i * 0.085, n, 0.1, 0.32)), ...(big ? [72, 79, 84, 88, 91] : [72, 79, 84, 88]).flatMap((n) => chip(end, n, big ? 1 : 0.75, big ? 0.1 : 0.12)), note(end, 48, 0.6, 0.22, "triangle")];
}

export function giftScore(moment: GiftMoment, g: Pick<Gift, "kind" | "detail" | "amount">): Sound[] {
  if (moment === "arrive") return [...chip(0, 79, 0.12, 0.25), ...chip(0.13, 84, 0.4, 0.25)];
  if (moment === "equip") return [...chip(0, 76, 0.07, 0.28), ...chip(0.07, 83, 0.07, 0.28), ...chip(0.14, 88, 0.28, 0.28)];
  if (moment === "reveal") return tune(g);
  return [
    // nœud qui saute (0 à 0,5 s)
    { at: 0.05, dur: 0.22, wave: "triangle", from: 180, to: 520, vol: 0.4 },
    { at: 0.4, dur: 0.09, wave: "square", from: 900, to: 240, vol: 0.2 },
    // rubans qui glissent (0,35 s), puis carte qui se retourne (0,75 s)
    { at: 0.38, dur: 0.36, wave: "noise", from: 900, to: 3800, vol: 0.28 },
    { at: 0.75, dur: 0.42, wave: "noise", from: 350, to: 1600, vol: 0.4 },
    { at: 0.75, dur: 0.36, wave: "sine", from: 260, to: 780, vol: 0.18 },
    ...tune(g).map((s) => ({ ...s, at: s.at + REVEAL_AT })),
  ];
}

/** Sons des cadeaux : activés d'origine, coupés par le haut-parleur de la fenêtre ou dans Réglages > Apparence. */
export const giftSoundOn = (pref: Record<string, unknown>): boolean => pref["giftSnd"] !== false;
