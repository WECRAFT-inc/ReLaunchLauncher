// Cadeaux : réponse du Worker revérifiée, carte choisie selon le cadeau.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeGifts } from "../src/main/relink/account";
import { giftScore, giftSoundOn, HUSH_AT, REVEAL_AT } from "../src/renderer/ui/giftScore";
import { cardLook } from "../src/renderer/ui/giftLook";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
test("cadeaux : champs bornés, cadeau abîmé ignoré", () => {
  const ok = { id: ID, kind: "eclats", ref: "eclats", name: "Éclats", amount: 500.7, from: "", message: "x".repeat(300), image: "https://a.fr/x.png" };
  const r = decodeGifts({ gifts: [ok, { ...ok, id: "../x" }, { ...ok, kind: "virus" }, { ...ok, ref: "a/b" }, null] });
  assert.equal(r.length, 1);
  assert.deepEqual({ ...r[0], message: r[0]!.message.length }, { id: ID, kind: "eclats", ref: "eclats", name: "Éclats", detail: "", amount: 500, from: "L'équipe ReLaunch", message: 140, image: null });
  assert.deepEqual(decodeGifts("abîmé"), []);
});
test("carte : couleurs du générateur selon le montant et le type", () => {
  const e = (amount: number) => cardLook({ kind: "eclats", name: "Éclats", detail: "", amount }).colors[0];
  assert.deepEqual([50, 100, 250, 500, 1000].map(e), ["#ff4d3a", "#110f3e", "#3c54bd", "#43b3d5", "#25aa96"]);
  assert.equal(cardLook({ kind: "shop", name: "Coffre", detail: "lootbox", amount: 3 }).main, "Coffre × 3");
  assert.equal(cardLook({ kind: "shop", name: "VIP", detail: "vip", amount: 1 }).title, "Bienvenue au club :");
});
test("sons : valeurs jouables, air calé sur la carte qui se retourne, son coupable", () => {
  const g = (kind: "skin" | "grade" | "eclats" | "shop" | "cosmetic", amount = 1) => ({ kind, detail: "", amount });
  for (const k of ["skin", "grade", "eclats", "shop", "cosmetic"] as const)
    for (const m of ["arrive", "open", "reveal", "equip"] as const)
      for (const s of giftScore(m, g(k))) {
        assert.ok(s.at >= 0 && s.dur > 0 && s.at + s.dur < 7 && s.vol > 0 && s.vol <= 1);
        assert.ok(Math.min(s.from, s.to) > 20 && Math.max(s.from, s.to) < 12_000);
      }
  assert.ok(giftScore("open", g("grade")).some((s) => s.at === REVEAL_AT));
  assert.ok(giftScore("reveal", g("eclats", 1000)).length > giftScore("reveal", g("eclats", 50)).length);
  // silence avant la révélation : aucun son fort entre le ruban qui cède et l'explosion
  assert.ok(giftScore("open", g("skin")).every((s) => s.at + s.dur <= HUSH_AT + 0.2 || s.at >= REVEAL_AT || s.vol <= 0.1));
  assert.deepEqual([giftSoundOn({}), giftSoundOn({ giftSnd: false })], [true, false]);
});
