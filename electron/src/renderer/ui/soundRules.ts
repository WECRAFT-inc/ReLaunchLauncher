// Son des skins : réglages du joueur et règles de lecture (fonctions pures, testées sans navigateur).
export interface SoundPrefs {
  /** null : le joueur n'a pas encore répondu à la question (aucun son). */
  on: boolean | null;
  /** Continuer fenêtre réduite ; continuer pendant le lancement et la partie (coupés par défaut). */
  background: boolean;
  inGame: boolean;
  /** Se taire quand une autre appli joue (non par défaut). */
  yields: boolean;
  /** 0 à 100. */
  music: number;
  play: number;
}
const vol = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 100 ? v : 50);
export const soundPrefs = (pref: Record<string, unknown>): SoundPrefs => ({ on: typeof pref["skSnd"] === "boolean" ? pref["skSnd"] : null, background: pref["skBg"] === true, inGame: pref["skGame"] === true, yields: pref["skYield"] === true, music: vol(pref["skMus"]), play: vol(pref["skPlay"]) });

export interface MusicContext {
  on: boolean;
  /** Fenêtre affichée (pas réduite). */
  visible: boolean;
  /** Une autre appli joue (Spotify, navigateur…). */
  other: boolean;
  /** Lancement en cours ou partie en cours. */
  game: boolean;
  /** Choix du joueur : voir SoundPrefs. */
  background: boolean;
  inGame: boolean;
  yields: boolean;
}
export function musicAllowed(c: MusicContext): boolean {
  if (!c.on || (c.other && c.yields)) return false;
  // en partie, le choix « en jeu » décide seul : le launcher est alors souvent réduit
  return c.game ? c.inGame : c.visible || c.background;
}

/** Réglage 0-100 vers gain : courbe au carré, plus naturelle à l'oreille. */
export const gainOf = (percent: number, skinVolume: number) => (percent / 100) ** 2 * skinVolume;
