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
  /** Part de la durée passée à monter (0 à 1) ; sans valeur : attaque nette, ou 0,4 pour un souffle. */
  rise?: number;
  /** Part envoyée dans l'écho de grande salle (0 à 1). */
  wet?: number;
}
export type GiftMoment = "arrive" | "open" | "reveal" | "equip";

/** Ouverture : la carte se charge, le ruban cède et tout se tait (HUSH_AT), puis la révélation (REVEAL_AT). En secondes. */
export const HUSH_AT = 1.9;
export const REVEAL_AT = 2.5;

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

/** Cloche lointaine : une note douce et son harmonique, dans l'écho. */
const bell = (at: number, n: number, dur: number, vol: number): Sound[] => [
  { ...note(at, n, dur, vol, "sine"), wet: 0.8 },
  { ...note(at, n + 19, dur * 0.5, vol * 0.3, "sine"), wet: 0.8 },
];
/** Battement de cœur : deux coups sourds. */
const heart = (at: number, vol: number): Sound[] => [
  { at, dur: 0.17, wave: "sine", from: 95, to: 42, vol },
  { at: at + 0.17, dur: 0.2, wave: "sine", from: 80, to: 38, vol: vol * 0.7 },
];

/** Montée de l'ouverture, jusqu'au silence. */
function build(): Sound[] {
  return [
    // grondement et accord étrange (seconde mineure, triton) qui enflent
    { at: 0, dur: HUSH_AT, wave: "triangle", from: 41, to: 82, vol: 0.4, rise: 0.92 },
    ...[57, 58, 63].map((n): Sound => ({ at: 0.1, dur: HUSH_AT - 0.1, wave: "sine", from: midi(n), to: midi(n + 5), vol: 0.1, rise: 0.9, wet: 0.5 })),
    { at: 0.1, dur: HUSH_AT - 0.1, wave: "noise", from: 220, to: 6500, vol: 0.34, rise: 0.94 },
    // le cœur s'emballe
    ...[0, 0.55, 1, 1.35, 1.62].flatMap((at, i) => heart(at, 0.45 + i * 0.07)),
    // le ruban cède
    { at: HUSH_AT, dur: 0.12, wave: "noise", from: 3200, to: 700, vol: 0.4, rise: 0.03, wet: 0.6 },
    // presque rien dans le noir : une seule cloche
    ...bell(HUSH_AT + 0.22, 92, 0.35, 0.1),
  ];
}
/** Explosion de lumière. */
function impact(big: boolean): Sound[] {
  return [
    { at: 0, dur: big ? 1.3 : 1, wave: "sine", from: 130, to: 30, vol: 0.75, wet: 0.35 },
    { at: 0, dur: big ? 1.2 : 0.9, wave: "noise", from: 5200, to: 500, vol: 0.42, rise: 0.01, wet: 0.5 },
    // nappe claire qui reste derrière l'air
    ...(big ? [48, 55, 64, 71, 74] : [48, 55, 64, 71]).map((n): Sound => ({ ...note(0.05, n, big ? 2.8 : 2.2, 0.09, "triangle"), rise: 0.12, wet: 0.6 })),
    // poussière d'étoiles
    ...Array.from({ length: big ? 12 : 8 }, (_, i) => bell(0.5 + i * 0.13, [96, 91, 98, 88, 95, 103][i % 6]!, 0.5, 0.055)).flat(),
  ];
}

export function giftScore(moment: GiftMoment, g: Pick<Gift, "kind" | "detail" | "amount">): Sound[] {
  // boîte à musique au loin, sur un accord qui ne se résout pas : on ne sait pas encore ce que c'est
  if (moment === "arrive") return [{ at: 0, dur: 2.6, wave: "triangle", from: 55, to: 55, vol: 0.22, rise: 0.4 }, ...[76, 83, 82, 78, 71].flatMap((n, i) => bell(0.15 + i * 0.3, n, 0.9, 0.2))];
  if (moment === "equip") return [...chip(0, 76, 0.07, 0.28), ...chip(0.07, 83, 0.07, 0.28), ...chip(0.14, 88, 0.28, 0.28)];
  const big = isBig(g);
  const end = [...impact(big), ...tune(g).map((s) => ({ ...s, at: s.at + 0.35, wet: 0.3 }))];
  return moment === "reveal" ? end : [...build(), ...end.map((s) => ({ ...s, at: s.at + REVEAL_AT }))];
}

/** Gros cadeau : révélation plus ample (son et étincelles). */
export const isBig = (g: Pick<Gift, "kind" | "detail" | "amount">): boolean => g.kind === "skin" || g.detail === "vip" || g.detail === "legendary" || (g.kind === "eclats" && g.amount >= 1000);

/** Sons des cadeaux : activés d'origine, coupés par le haut-parleur de la fenêtre ou dans Réglages > Apparence. */
export const giftSoundOn = (pref: Record<string, unknown>): boolean => pref["giftSnd"] !== false;
