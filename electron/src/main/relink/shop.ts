// Boutique ReLink : réponses du Worker (GET /shop, GET /shop/purchases/me) revérifiées avant d'arriver dans l'interface.
// Prix, stock, limites et débit sont décidés par le Worker au moment de l'achat ; rien n'est calculé de confiance ici.
import type { ShopItem, ShopPurchase } from "../../shared/api";
import { str } from "./worker";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
/** Entier entre min et 1e9, sinon null. */
const int = (v: unknown, min = 0): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= 1e9 ? v : null);
const category = (v: unknown): string => (typeof v === "string" && /^[a-z_]{1,40}$/.test(v) ? v : "other");

/** Même limite que le Worker (SHOP_MAX_QTY_PER_ORDER). */
export const SHOP_MAX_QTY = 100;

export function decodeShop(v: unknown): ShopItem[] {
  const list = obj(v)["items"];
  return (Array.isArray(list) ? list : []).slice(0, 300).flatMap((x): ShopItem[] => {
    const o = obj(x);
    const id = int(o["id"], 1);
    const name = str(o["name"], 120);
    const base = int(o["price_eclats"]);
    if (id === null || !name || base === null) return [];
    const promo = o["promo_active"] === 1 || o["promo_active"] === true ? int(o["promo_price"]) : null;
    const max = int(o["max_total"]);
    return [
      {
        id,
        name,
        category: category(o["category"]),
        desc: str(o["description"], 600),
        price: promo ?? base,
        oldPrice: promo !== null && promo < base ? base : null,
        pack: int(o["pack_quantity"], 1) ?? 1,
        maxPerPlayer: int(o["max_per_player"]),
        left: max === null ? null : Math.max(0, max - (int(o["purchased_total"]) ?? 0)),
      },
    ];
  });
}

export function decodePurchases(v: unknown): ShopPurchase[] {
  const list = obj(v)["purchases"];
  return (Array.isArray(list) ? list : []).slice(0, 50).flatMap((x): ShopPurchase[] => {
    const o = obj(x);
    const id = int(o["id"], 1);
    const itemId = int(o["item_id"], 1);
    const name = str(o["name"], 120);
    if (id === null || itemId === null || !name) return [];
    // dates SQLite du Worker : « AAAA-MM-JJ HH:MM:SS », en UTC
    const raw = str(o["created_at"], 40);
    const ms = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(raw) ? `${raw.replace(" ", "T")}Z` : raw);
    const st = o["status"];
    return [
      {
        id,
        itemId,
        name,
        category: category(o["category"]),
        quantity: int(o["quantity"], 1) ?? 1,
        spent: int(o["eclats_spent"]) ?? 0,
        status: st === "fulfilled" || st === "cancelled" ? st : "pending",
        at: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
      },
    ];
  });
}
