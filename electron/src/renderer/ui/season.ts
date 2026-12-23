// Skins de saison, côté interface : quand en appliquer un tout seul, et quoi remettre à la fin de sa période.
import type { InstalledSkin } from "../../shared/api";

const isSeason = (key: string) => key.startsWith("season-");
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** Réglages à enregistrer quand le joueur choisit lui-même un skin ("" = Classique). */
export function chooseSkin(pref: Record<string, unknown>, key: string): Record<string, unknown> {
  const cur = text(pref["lskin"]);
  // skin de saison : on retient celui d'avant, pour le remettre à la fin
  const back = isSeason(key) ? (isSeason(cur) ? text(pref["lskinBack"]) : cur) : "";
  return { lskin: key || null, lskinBack: back || null };
}

/**
 * Changement à faire selon les skins de saison du moment, ou null.
 * - période finie : retour au skin d'avant ;
 * - nouvelle période : application automatique, UNE fois, et seulement si le joueur est en Classique (un skin
 *   qu'il a choisi est gardé ; s'il change ensuite de skin, on n'insiste pas).
 */
export function seasonPatch(pref: Record<string, unknown>, skins: readonly InstalledSkin[]): Record<string, unknown> | null {
  const cur = text(pref["lskin"]);
  if (isSeason(cur) && !skins.some((s) => s.key === cur)) return { lskin: text(pref["lskinBack"]) || null, lskinBack: null };
  if (pref["lskinAuto"] === false) return null;
  const seen = Array.isArray(pref["lskinSeen"]) ? pref["lskinSeen"].filter((x): x is string => typeof x === "string") : [];
  const fresh = skins.filter((s) => s.season?.auto && !seen.includes(s.season.period));
  if (!fresh.length) return null;
  const lskinSeen = [...seen, ...fresh.map((s) => s.season!.period)].slice(-20);
  const custom = !isSeason(cur) && skins.some((s) => s.key === cur);
  return custom ? { lskinSeen } : { ...chooseSkin(pref, fresh[0]!.key), lskinSeen };
}
