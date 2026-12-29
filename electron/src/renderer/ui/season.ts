// Skins de saison, côté interface : quand en appliquer un tout seul, et quoi remettre à la fin de sa période.
import type { InstalledSkin } from "../../shared/api";

const isSeason = (key: string) => key.startsWith("season-");
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** Réglages à enregistrer quand le joueur choisit lui-même un skin ("" = Classique). */
export function chooseSkin(pref: Record<string, unknown>, key: string): Record<string, unknown> {
  const cur = text(pref["lskin"]);
  // skin de saison : on retient celui d'avant, pour le remettre à la fin
  const back = isSeason(key) ? (isSeason(cur) ? text(pref["lskinBack"]) : cur) : "";
  // une fête pendant une saison (Halloween en automne) : la saison revient à la fin de la fête
  const next = isSeason(key) && isSeason(cur) ? (key === cur ? text(pref["lskinNext"]) : cur) : "";
  return { lskin: key || null, lskinBack: back || null, lskinNext: next || null };
}

/**
 * Changement à faire selon les skins de saison du moment, ou null.
 * - période finie : retour à la saison encore en cours qu'elle avait remplacée, sinon au skin d'avant ;
 * - nouvelle période : application automatique, UNE fois, et seulement si le joueur est en Classique (un skin
 *   qu'il a choisi est gardé ; s'il change ensuite de skin, on n'insiste pas).
 */
export function seasonPatch(pref: Record<string, unknown>, skins: readonly InstalledSkin[]): Record<string, unknown> | null {
  const cur = text(pref["lskin"]);
  if (isSeason(cur) && !skins.some((s) => s.key === cur)) {
    const next = text(pref["lskinNext"]);
    if (pref["lskinAuto"] !== false && isSeason(next) && skins.some((s) => s.key === next)) return { lskin: next, lskinNext: null };
    return { lskin: text(pref["lskinBack"]) || null, lskinBack: null, lskinNext: null };
  }
  if (pref["lskinAuto"] === false) return null;
  const seen = Array.isArray(pref["lskinSeen"]) ? pref["lskinSeen"].filter((x): x is string => typeof x === "string") : [];
  const fresh = skins.filter((s) => s.season?.auto && !seen.includes(s.season.period));
  if (!fresh.length) return null;
  const lskinSeen = [...seen, ...fresh.map((s) => s.season!.period)].slice(-20);
  const custom = !isSeason(cur) && skins.some((s) => s.key === cur);
  if (custom) return { lskinSeen };
  // la liste suit l'ordre du calendrier : une période moins prioritaire ne remplace pas celle qui est équipée
  const order = skins.map((s) => s.key);
  if (isSeason(cur) && order.indexOf(cur) < order.indexOf(fresh[0]!.key)) return { lskinSeen, lskinNext: fresh[0]!.key };
  const patch = chooseSkin(pref, fresh[0]!.key);
  // première ouverture pendant une fête : la saison du moment prendra la suite
  if (!isSeason(cur) && fresh[1]) patch["lskinNext"] = fresh[1].key;
  return { ...patch, lskinSeen };
}
