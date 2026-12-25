// Règles d'affichage de la boutique (le Worker refait tous ces contrôles au moment de l'achat).
import type { RelinkSkin, ShopItem, ShopPurchase } from "../../shared/api";

/** Ce que le joueur peut encore prendre de cet article (limite par joueur et stock), sans compter son solde. */
function room(i: ShopItem, mine: ShopPurchase[] | null): { limit: number; stock: number } {
  const had = (mine ?? []).filter((p) => p.itemId === i.id && p.status !== "cancelled").reduce((s, p) => s + p.quantity, 0);
  return { limit: i.maxPerPlayer === null ? Infinity : i.maxPerPlayer - had, stock: i.left ?? Infinity };
}

/** Pourquoi un article ne peut pas être acheté (« ok » sinon). `eclats` null : pas connecté. */
export function buyable(i: ShopItem, eclats: number | null, mine: ShopPurchase[] | null): "ok" | "login" | "stock" | "limit" | "poor" {
  const r = room(i, mine);
  if (r.stock < 1) return "stock";
  if (eclats === null) return "login";
  if (r.limit < 1) return "limit";
  return eclats < i.price ? "poor" : "ok";
}

/** Quantité maximale proposée (100 au plus, comme le Worker). */
export function maxQty(i: ShopItem, eclats: number, mine: ShopPurchase[] | null): number {
  const r = room(i, mine);
  return Math.max(1, Math.min(100, r.limit, r.stock, i.price > 0 ? Math.floor(eclats / i.price) : 100));
}

/** Catalogue public + skins à code possédés (que le Worker n'annonce qu'à leurs propriétaires). */
export function allSkins(catalog: RelinkSkin[] | undefined, mine: RelinkSkin[] | undefined): RelinkSkin[] {
  const pub = catalog ?? [];
  return [...pub, ...(mine ?? []).filter((c) => !pub.some((p) => p.id === c.id))];
}

/** Un skin qui ne s'obtient qu'avec un code n'est jamais montré à qui ne l'a pas. */
export function inCatalog(c: RelinkSkin, owned: ReadonlySet<string>): boolean {
  const u = c.unlock;
  return owned.has(c.id) || !u.code || u.event || u.shop > 0 || u.achievement || u.premium;
}
