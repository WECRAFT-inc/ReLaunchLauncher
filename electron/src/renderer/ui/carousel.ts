// Carrousel de l'accueil et images des actualités : règles pures (sans React ni DOM), vérifiées par tests/carousel.test.ts.
export interface PanelCarousel {
  count: number;
  autoplay: boolean;
  speedSeconds: number;
}

/** Réglages du panel admin (Accueil > Carrousel) ; le joueur ne peut que forcer ou couper le défilement. */
export function carouselOf(panel: PanelCarousel | null | undefined, player: boolean | null): { n: number; auto: boolean; seconds: number } {
  const count = Number(panel?.count);
  const speed = Number(panel?.speedSeconds);
  return {
    n: Number.isFinite(count) ? Math.max(1, Math.min(5, Math.round(count))) : 3,
    auto: player ?? panel?.autoplay !== false,
    seconds: Number.isFinite(speed) ? Math.max(3, Math.min(60, speed)) : 7,
  };
}

/**
 * Choix enregistré du joueur ; null : il suit le panel. Les anciennes versions enregistraient aussi un nombre et une
 * vitesse figés dans le launcher (« n », « speed ») : ils sont ignorés, seul un défilement coupé est repris.
 */
export function cleanCar(v: unknown): { auto: boolean | null } {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  if (o["auto"] === false) return { auto: false };
  return { auto: o["auto"] === true && !("n" in o) ? true : null };
}

/** Image de chaque article : celle de l'encart qui le met en avant (le panel n'en met pas sur l'article lui-même). */
export function newsImages(cards: readonly { newsId: string | null; img: string | null }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of cards) if (c.newsId && c.img && !(c.newsId in out)) out[c.newsId] = c.img;
  return out;
}

/** Étiquette affichée après le type, sauf si elle le répète (« Event · Event »). */
export function extraLabel(type: string, label: string): string {
  const k = (s: string) => s.trim().toLocaleLowerCase("fr-FR").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return k(label) === k(type) ? "" : label.trim();
}
