// Boutique : réponses du Worker revérifiées, règles d'affichage, et achat protégé (prix changé, coupure, double clic).
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { RelinkAccount } from "../src/main/relink/account";
import { decodePurchases, decodeShop } from "../src/main/relink/shop";
import { buyable, maxQty } from "../src/renderer/ui/shopRules";
import { tempDir } from "./helpers";

const ROW = { id: 2, item_key: "k", category: "lootbox", name: "Lootbox Iron", description: null, price_eclats: 100, pack_quantity: 5, max_per_player: 3, max_total: 10, purchased_total: 4, promo_price: 80, promo_active: 1, sort_order: 0 };

test("articles : promo, stock et valeurs invalides", () => {
  const [a, b, ...rest] = decodeShop({ items: [ROW, { ...ROW, id: 3, category: "<b>", promo_active: 0, max_total: null, max_per_player: null }, { ...ROW, id: "4" }, { ...ROW, name: "" }, { ...ROW, price_eclats: -5 }, null] });
  assert.deepEqual([a!.price, a!.oldPrice, a!.left, a!.pack, a!.desc], [80, 100, 6, 5, ""]);
  assert.deepEqual([b!.price, b!.oldPrice, b!.left, b!.category], [100, null, null, "other"]);
  assert.equal(rest.length, 0);
  assert.equal(decodeShop({ items: [{ ...ROW, purchased_total: 50 }] })[0]!.left, 0);
  assert.deepEqual(decodeShop("abîmé"), []);
});

test("achats : date UTC de SQLite, statut inconnu = en attente", () => {
  const [p, q] = decodePurchases({ purchases: [{ id: 1, item_id: 2, quantity: 2, eclats_spent: 160, status: "fulfilled", created_at: "2026-12-24 04:00:00", name: "X", category: "vip" }, { id: 2, item_id: 2, status: "?", created_at: "hier", name: "Y" }] });
  assert.deepEqual([p!.at, p!.status, p!.quantity, p!.spent], ["2026-12-24T04:00:00.000Z", "fulfilled", 2, 160]);
  assert.deepEqual([q!.at, q!.status], [null, "pending"]);
});

test("règles : connexion, stock, limite par joueur (achats annulés exclus), solde et quantité", () => {
  const [i] = decodeShop({ items: [ROW] });
  const buys = decodePurchases({ purchases: [{ id: 1, item_id: 2, quantity: 2, status: "pending", name: "X" }, { id: 2, item_id: 2, quantity: 9, status: "cancelled", name: "X" }] });
  assert.equal(buyable(i!, null, null), "login");
  assert.equal(buyable(i!, 79, buys), "poor");
  assert.equal(buyable(i!, 80, buys), "ok");
  assert.equal(buyable({ ...i!, left: 0 }, 1000, buys), "stock");
  assert.equal(buyable({ ...i!, maxPerPlayer: 2 }, 1000, buys), "limit");
  assert.equal(maxQty(i!, 1000, buys), 1);
  assert.equal(maxQty(i!, 170, null), 2);
  assert.equal(maxQty({ ...i!, price: 0, left: null, maxPerPlayer: null }, 0, null), 100);
});

test("achat : le prix affiché est revérifié, un seul achat à la fois, coupure signalée sans pousser à repayer", async () => {
  const { dir, cleanup } = tempDir("shop");
  try {
    mkdirSync(dir, { recursive: true });
    const user = { id: "123456789", pseudo: "Test", eclats: 500 };
    writeFileSync(path.join(dir, "relink_session.bin"), JSON.stringify({ token: "x".repeat(40), user, expiresAt: null, me: null, checkedAt: null, team: false }));
    const calls: string[] = [];
    let cut = false;
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });
    const net = async (url: string, init: { method: string; body?: string; headers: Record<string, string> }) => {
      const p = new URL(url).pathname;
      calls.push(`${init.method} ${p}${init.body ?? ""}`);
      if (p === "/shop") {
        assert.equal(init.headers["Authorization"], undefined, "le jeton n'est pas envoyé pour une liste publique");
        return json({ items: [ROW] });
      }
      if (p === "/shop/2/purchase") {
        if (cut) throw new Error("coupure");
        return json({ ok: true, item: "Lootbox Iron", quantity: 2, spent: 160, balance: 340 });
      }
      return json({ user: { ...user, eclats: 340 }, launcherSkins: [], purchases: [] });
    };
    const acc = new RelinkAccount({ dataDir: dir, userAgent: "t", openExternal: async () => undefined, secrets: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() }, net: { fetch: net } as never });
    await assert.rejects(acc.buyItem(2, 2, 100), /prix vient de changer/);
    await assert.rejects(acc.buyItem(9, 1, 80), /plus en vente/);
    await assert.rejects(acc.buyItem(2, 0, 0), /Quantité invalide/);
    assert.ok(!calls.some((c) => c.startsWith("POST")), "aucun achat envoyé");
    const [ok, twice] = await Promise.allSettled([acc.buyItem(2, 2, 160), acc.buyItem(2, 2, 160)]);
    assert.equal(ok.status, "fulfilled");
    assert.equal(twice.status, "rejected");
    assert.deepEqual(calls.filter((c) => c.startsWith("POST")), ['POST /shop/2/purchase{"quantity":2}']);
    if (ok.status === "fulfilled") assert.match(ok.value.message, /160 éclats \(il t'en reste 340\)/);
    cut = true;
    await assert.rejects(acc.buyItem(2, 1, 80), /Mes achats/);
  } finally {
    cleanup();
  }
});
