// Skins de saison : livrés AVEC le launcher (dossier src/skins-saison/<dossier>/), visibles seulement pendant
// leur période. Aucun serveur : la date est celle du PC.
//
// Ajouter un skin de saison :
//   1. créer src/skins-saison/<dossier>/ avec skin.json et ses images (même format que docs/SKINS-RELAUNCH.md) ;
//   2. ajouter une ligne dans SEASONS ci-dessous.
import type { SkinSeason } from "../../shared/api";

export interface SeasonEntry {
  /** Nom du dossier dans src/skins-saison (minuscules, chiffres, tirets). */
  folder: string;
  /** Premier et dernier jour INCLUS : "MM-JJ" = tous les ans, "AAAA-MM-JJ" = une seule fois. */
  from: string;
  to: string;
  /** true : s'applique tout seul au début de la période, sauf si le joueur a choisi un skin ; false : seulement dans la liste. */
  auto: boolean;
}

/** Pâques change de date chaque année : du vendredi au lundi, à compléter après la dernière ligne. */
const EASTER: readonly (readonly [from: string, to: string])[] = [
  ["2027-03-26", "2027-03-29"],
  ["2028-04-14", "2028-04-17"],
  ["2029-03-30", "2029-04-02"],
  ["2030-04-19", "2030-04-22"],
  ["2031-04-11", "2031-04-14"],
  ["2032-03-26", "2032-03-29"],
  ["2033-04-15", "2033-04-18"],
  ["2034-04-07", "2034-04-10"],
  ["2035-03-23", "2035-03-26"],
  ["2036-04-11", "2036-04-14"],
];

/**
 * Calendrier des skins de saison. En cas de chevauchement, le premier de la liste s'applique : les fêtes passent
 * donc avant la saison en cours, qui revient à la fin de la fête (voir ui/season.ts).
 */
export const SEASONS: readonly SeasonEntry[] = [
  { folder: "noel-au-village", from: "12-01", to: "12-30", auto: true },
  { folder: "nouvel-an-2027", from: "2026-12-31", to: "2027-01-02", auto: true },
  ...EASTER.map(([from, to]) => ({ folder: "la-chasse-aux-oeufs", from, to, auto: true })),
  { folder: "nuit-du-14-juillet", from: "07-13", to: "07-15", auto: true },
  { folder: "le-manoir-hante", from: "10-24", to: "11-01", auto: true },
  { folder: "printemps-en-fleurs", from: "03-20", to: "06-20", auto: true },
  { folder: "coucher-de-soleil", from: "06-21", to: "09-22", auto: true },
  { folder: "foret-d-automne", from: "09-23", to: "11-30", auto: true },
];

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const YEARLY = /^\d{2}-\d{2}$/;
const ONCE = /^\d{4}-\d{2}-\d{2}$/;

/** Période en cours pour cette entrée (heure locale), ou null hors période. */
export function currentSeason(e: SeasonEntry, now: Date): SkinSeason | null {
  const today = dayOf(now);
  let from = e.from;
  let to = e.to;
  if (YEARLY.test(from) && YEARLY.test(to)) {
    const y = now.getFullYear();
    if (from <= to) {
      from = `${y}-${from}`;
      to = `${y}-${to}`;
    } else {
      // période à cheval sur le Nouvel An : on est soit à la fin de celle de l'an dernier, soit dans celle de cette année
      const start = today.slice(5) <= to ? y - 1 : y;
      from = `${start}-${from}`;
      to = `${start + 1}-${to}`;
    }
  } else if (!ONCE.test(from) || !ONCE.test(to)) return null;
  if (today < from || today > to) return null;
  return { period: `${e.folder}@${from}`, until: to, auto: e.auto };
}
