// Grades affichés sur la carte « Partager mes stats » : 5 au plus, choisis dans la page Grades (gardé sur ce PC).
import type { Grade } from "../../shared/api";

export const CARD_MAX = 5;

/**
 * Grades à dessiner, dans l'ordre. `saved` : identifiants choisis, null si le joueur n'a rien choisi
 * (alors : le grade affiché à côté du pseudo, puis les plus récents). Un grade non possédé n'apparaît jamais.
 */
export function pickCardGrades(grades: Grade[], equipped: string | null, saved: string[] | null): Grade[] {
  const own = grades.filter((g) => g.earnedAt);
  if (saved) return saved.flatMap((id) => own.find((g) => g.id === id) ?? []).slice(0, CARD_MAX);
  return own.sort((a, b) => Number(b.id === equipped) - Number(a.id === equipped) || Date.parse(b.earnedAt!) - Date.parse(a.earnedAt!)).slice(0, CARD_MAX);
}

const key = (uid: string) => `relaunch-card-grades:${uid}`;
export function savedCardGrades(uid: string): string[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(key(uid)) ?? "null") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}
export function saveCardGrades(uid: string, ids: string[]): void {
  try {
    localStorage.setItem(key(uid), JSON.stringify(ids));
  } catch {
    // stockage indisponible : le choix ne vaut que pour cette page
  }
}
