// Déroulé d'un cadeau : temps de la scène et sons à jouer. Données pures, partagées par giftScene.ts et giftSound.ts.
import type { Gift } from "../../shared/api";

/** En secondes depuis « Ouvrir » : le sceau casse, la carte montre sa face, la scène est finie. Les sons sont mixés sur ces temps. */
export const SNAP_AT = 1.45;
export const REVEAL_AT = 4.2;
export const OPEN_S = 5.2;
/** « Passer » saute juste avant la révélation. */
export const SKIP_TO = 4;

export type GiftMoment = "arrive" | "open" | "skip" | "reveal" | "equip";
/** Fichiers de assets/cadeau/sons (tools/cadeau/orch.py). La liste est aussi vérifiée par le processus principal. */
export type GiftSoundName = "arrive" | "open" | "reveal" | "reveal-big" | "reveal-eclats" | "equip";
type What = Pick<Gift, "kind" | "detail" | "amount">;

/** Gros cadeau : révélation plus ample (musique). */
export const isBig = (g: What): boolean => g.kind === "skin" || g.detail === "vip" || g.detail === "legendary" || (g.kind === "eclats" && g.amount >= 1000);

/** Sons d'un moment, avec leur départ en secondes. */
export function giftSounds(moment: GiftMoment, g: What): { name: GiftSoundName; at: number }[] {
  if (moment === "arrive" || moment === "equip") return [{ name: moment, at: 0 }];
  const end: GiftSoundName = isBig(g) ? "reveal-big" : g.kind === "eclats" ? "reveal-eclats" : "reveal";
  if (moment === "reveal") return [{ name: end, at: 0 }];
  if (moment === "skip") return [{ name: end, at: REVEAL_AT - SKIP_TO }];
  return [{ name: "open", at: 0 }, { name: end, at: REVEAL_AT }];
}

/** Sons des cadeaux : activés d'origine, coupés par le haut-parleur de la fenêtre ou dans Réglages > Apparence. */
export const giftSoundOn = (pref: Record<string, unknown>): boolean => pref["giftSnd"] !== false;
