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

/** Calendrier des skins de saison. En cas de chevauchement, le premier de la liste s'applique. */
export const SEASONS: readonly SeasonEntry[] = [
  { folder: "noel-au-village", from: "12-01", to: "12-30", auto: true },
  { folder: "nouvel-an-2027", from: "2026-12-31", to: "2027-01-02", auto: true },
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
